import { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useSiteStore } from '../stores/site';
import { useToastStore } from '../stores/toast';
import { api } from '../lib/api';
import { sendAgentCommand } from '../lib/agentApi';
import { adminWs } from '../lib/ws';
import { Spinner } from '../components/ui/Spinner';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { Chip, SearchInput, TableCard } from '../components/ui/Controls';
import { StatusBadge, StatusDot } from '../components/ui/Status';
import { STATUS_LABEL } from '../lib/status';
import { DeviceSyncBadge } from '../components/DeviceSyncBadge';
import { useDeviceSyncTracking } from '../hooks/useDeviceSyncTracking';
import type { Device } from '../lib/types';
import { useDeviceSyncStore } from '../stores/deviceSync';
import {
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
  ScreenShare,
} from 'lucide-react';
import { useHilightLock } from '../hooks/useHilightLock';
import { SessionBusyCard } from '../components/hilight/SessionBusyCard';
import { forceReleaseHilight } from '../lib/hilightApi';

/** The three connectivity states, as filter chips. Each carries its StatusDot,
 *  so the filter reads by shape and not by hue alone. */
const STATUS_CHIPS: Array<Device['status']> = ['online', 'offline', 'error'];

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
  const [releasingHilight, setReleasingHilight] = useState(false);

  // Shared query entry — the detail page and the HiLight page read the same
  // one, so the whole admin makes a single lock poll rather than three.
  const hilightLock = useHilightLock();

  // Fetch devices
  const { data: devices = [], isLoading } = useQuery({
    queryKey: ['devices', activeSiteId],
    queryFn: () => api.get<Device[]>(`/devices?site_id=${activeSiteId}`),
    enabled: !!activeSiteId,
  });
  const deviceSyncStatuses = useDeviceSyncStore((state) => state.statuses);

  useDeviceSyncTracking(devices.map((device) => device.id));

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

  // Stats
  const onlineCount = devices.filter(d => d.status === 'online').length;
  const errorCount = devices.filter(d => d.status === 'error').length;

  // No site selected
  if (!activeSiteId) {
    return (
      <div className="grid">
        <h1>Devices</h1>
        <EmptyState
          icon={Monitor}
          title="No site selected"
          description="Please select a site from the header to view devices."
        />
      </div>
    );
  }

  return (
    <div className="grid">
      {/* Header */}
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1>Devices</h1>
          {!isLoading && devices.length > 0 && (
            <div className="sm t2" style={{ marginTop: 2 }}>
              {devices.length} total &middot; {onlineCount} online
              {errorCount > 0 && <span style={{ color: 'var(--warn)' }}> &middot; {errorCount} error</span>}
              {selected.size > 0 && <span style={{ color: 'var(--text)', fontWeight: 500 }}> &middot; {selected.size} selected</span>}
            </div>
          )}
        </div>
        <Button onClick={() => navigate('/devices/new')}>
          <Plus />
          Add device
        </Button>
      </div>

      {/* Search + filters */}
      {!isLoading && devices.length > 0 && (
        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search devices…"
            style={{ flex: '1 1 240px', minWidth: 180, maxWidth: 420 }}
          />

          {STATUS_CHIPS.map((s) => (
            <Chip key={s} on={statusFilter === s} onClick={() => setStatusFilter(statusFilter === s ? '' : s)}>
              <StatusDot status={s} />
              {STATUS_LABEL[s]}
            </Chip>
          ))}

          {/* Open-ended set derived from the data, so a select rather than chips. */}
          <select
            className="input"
            style={{ width: 'auto' }}
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            aria-label="Filter by type"
          >
            <option value="">All types</option>
            {deviceTypes.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>

          {hasActiveFilters && (
            <button className="btn sm" onClick={clearFilters}>
              <X />
              Clear
            </button>
          )}
        </div>
      )}

      {/* Bulk actions bar */}
      {selected.size > 0 && (
        <div className="card row" style={{ flexWrap: 'wrap', gap: 8 }}>
          <span className="sm"><b>{selected.size} selected</b></span>

          <button className="btn sm" disabled={bulkLoading} onClick={() => setBulkPowerConfirm({ action: 'power_on', label: 'Power On' })}>
            <Power />
            Power On
          </button>
          <button className="btn sm" disabled={bulkLoading} onClick={() => setBulkPowerConfirm({ action: 'power_off', label: 'Power Off' })}>
            <PowerOff />
            Power Off
          </button>
          <button className="btn sm" disabled={bulkLoading} onClick={() => setBulkPowerConfirm({ action: 'restart', label: 'Restart' })}>
            <RotateCcw />
            Restart
          </button>

          <span style={{ width: 1, height: 18, background: 'var(--border)' }} />

          <button
            className="btn sm"
            disabled={bulkLoading}
            onClick={() => setBulkAgentConfirm({ command: 'system:reboot', label: 'Reboot' })}
            title="Send reboot command to selected agents"
          >
            <Cpu />
            Reboot
          </button>
          <button
            className="btn sm"
            disabled={bulkLoading}
            onClick={() => bulkAgentAction('kiosk:restart', 'Restart Browser')}
            title="Restart browser on selected agents"
          >
            <Terminal />
            Browser
          </button>
          <button
            className="btn sm"
            disabled={bulkLoading}
            onClick={() => bulkAgentAction('kiosk:screenshot', 'Screenshot')}
            title="Capture screenshots from selected agents"
          >
            <Camera />
            Screenshot
          </button>

          <span style={{ width: 1, height: 18, background: 'var(--border)' }} />

          <button
            className="btn sm danger"
            disabled={bulkLoading}
            onClick={() => setBulkDeleteConfirm(true)}
            title="Delete selected devices"
          >
            <Trash2 />
            Delete
          </button>
        </div>
      )}

      {/* Remote holds exactly one session across the whole fleet. Saying so
          here — with a name — is what stops two admins racing each other. */}
      {hilightLock.data?.session && (
        <SessionBusyCard
          variant="banner"
          holder={hilightLock.data.session}
          releasing={releasingHilight}
          onForceRelease={async () => {
            setReleasingHilight(true);
            try {
              await forceReleaseHilight();
              addToast('success', 'Remote session released');
              await hilightLock.refetch();
            } catch (err) {
              addToast('error', err instanceof Error ? err.message : 'Could not release the session');
            } finally {
              setReleasingHilight(false);
            }
          }}
        />
      )}

      {/* Loading */}
      {isLoading && <Spinner size="lg" label="Loading devices" />}

      {/* Empty state */}
      {!isLoading && filtered.length === 0 && (
        <EmptyState
          icon={Monitor}
          title={hasActiveFilters ? 'No matching devices' : 'No devices'}
          description={
            hasActiveFilters
              ? 'Try adjusting your search or filters.'
              : 'Devices are physical screens, kiosks, and projectors. Register one to start displaying content.'
          }
          action={
            hasActiveFilters ? (
              <button className="btn" onClick={clearFilters}>
                Clear filters
              </button>
            ) : undefined
          }
        />
      )}

      {/* Data table — all nine columns kept, including the ones Curato drops. */}
      {!isLoading && filtered.length > 0 && (
        <TableCard>
          <thead>
            <tr>
              <th style={{ width: 38 }}>
                <input
                  type="checkbox"
                  checked={allSelected}
                  ref={(el) => {
                    if (el) el.indeterminate = someSelected;
                  }}
                  onChange={toggleAll}
                  aria-label="Select all devices"
                  style={{ cursor: 'pointer' }}
                />
              </th>
              <th style={{ width: 100 }}>Status</th>
              <th>Name</th>
              <th className="hidden md:table-cell">App</th>
              <th>Type</th>
              <th className="hidden md:table-cell" style={{ width: 120 }}>System</th>
              <th className="hidden lg:table-cell">IP address</th>
              <th className="hidden sm:table-cell">Last seen</th>
              <th style={{ width: 52 }} />
            </tr>
          </thead>
          <tbody>
            {filtered.map((device) => (
              <tr key={device.id} className="click" onClick={() => navigate(`/devices/${device.id}`)}>
                <td onClick={(e) => e.stopPropagation()}>
                  <input
                    type="checkbox"
                    checked={selected.has(device.id)}
                    onChange={() => toggleOne(device.id)}
                    aria-label={`Select ${device.display_name}`}
                    style={{ cursor: 'pointer' }}
                  />
                </td>
                <td>
                  <StatusBadge status={device.status} />
                </td>
                <td>
                  <b>{device.display_name}</b>
                  {device.app_id && (
                    <div style={{ marginTop: 3 }}>
                      <DeviceSyncBadge status={deviceSyncStatuses[device.id]} />
                    </div>
                  )}
                </td>
                <td className="hidden md:table-cell" onClick={(e) => e.stopPropagation()}>
                  {device.app_id ? (
                    <button className="btn sm" onClick={() => navigate(`/apps/${device.app_id}`)}>
                      {device.app_name || 'View app'}
                    </button>
                  ) : (
                    <span className="t2">—</span>
                  )}
                </td>
                <td className="t3 capitalize">{device.type}</td>
                <td className="hidden md:table-cell">
                  <StatusBadge status={device.agent_connected ? 'online' : 'offline'} />
                </td>
                <td className="sm t2 hidden lg:table-cell mono">{device.ip_address || '—'}</td>
                <td className="sm t2 hidden sm:table-cell">{formatHeartbeat(device.last_seen)}</td>
                {/* Delete appears once the row is selected rather than on hover.
                    The old opacity-0/group-hover pair left it invisible to
                    keyboard and touch; the checkbox is the discoverable step. */}
                <td onClick={(e) => e.stopPropagation()}>
                  <div className="row" style={{ gap: 4, justifyContent: 'flex-end' }}>
                    {device.agent_connected && (
                      <button
                        className="btn sm"
                        onClick={() => navigate(`/devices/${device.id}/hilight`)}
                        aria-label={`Remote control ${device.display_name}`}
                        title="Remote — watch and control this screen"
                      >
                        <ScreenShare />
                      </button>
                    )}
                    {selected.has(device.id) && (
                      <button
                        className="btn sm danger"
                        onClick={() => setDeleteTarget(device)}
                        aria-label={`Delete ${device.display_name}`}
                        title="Delete device"
                      >
                        <Trash2 />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </TableCard>
      )}

      {/* Footer count */}
      {!isLoading && filtered.length > 0 && (
        <div className="sm t2">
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
