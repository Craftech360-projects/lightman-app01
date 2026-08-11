import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CheckCircle2,
  X,
  AlertTriangle,
} from 'lucide-react';
import { api } from '../lib/api';
import { adminWs } from '../lib/ws';
import { useSiteStore } from '../stores/site';
import { useToastStore } from '../stores/toast';
import { formatDateTime } from '../lib/utils';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Spinner } from '../components/ui/Spinner';
import { EmptyState } from '../components/ui/EmptyState';
import { Chip, TableCard } from '../components/ui/Controls';
import type { Alert, Device } from '../lib/types';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const PER_PAGE = 25;

const SEVERITY_OPTIONS = ['all', 'critical', 'high', 'medium', 'low'] as const;

const TYPE_OPTIONS = [
  'all',
  'device_offline',
  'disk_space',
  'memory_usage',
  'cpu_usage',
  'network_error',
  'heartbeat_timeout',
  'content_sync_failed',
  'display_error',
] as const;

const STATUS_OPTIONS = ['all', 'unacknowledged', 'acknowledged'] as const;

type SeverityFilter = (typeof SEVERITY_OPTIONS)[number];
type TypeFilter = (typeof TYPE_OPTIONS)[number];
type StatusFilter = (typeof STATUS_OPTIONS)[number];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatRelativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const seconds = Math.floor(diff / 1000);
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function severityBadgeVariant(severity: Alert['severity']): 'danger' | 'warning' | 'info' {
  if (severity === 'critical' || severity === 'high') return 'danger';
  if (severity === 'medium') return 'warning';
  return 'info';
}

function severityLabel(severity: string): string {
  return severity.charAt(0).toUpperCase() + severity.slice(1);
}

function typeLabel(type: string): string {
  return type
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

// ---------------------------------------------------------------------------
// Response type
// ---------------------------------------------------------------------------

interface AlertsResponse {
  alerts: Alert[];
  total: number;
}

// ---------------------------------------------------------------------------
// Expanded row detail
// ---------------------------------------------------------------------------

function KV({ label, children, mono }: { label: string; children: React.ReactNode; mono?: boolean }) {
  return (
    <div>
      <div className="lbl">{label}</div>
      <div className={mono ? 'sm t3 mono' : 't3'} style={{ marginTop: 2, wordBreak: 'break-all' }}>{children}</div>
    </div>
  );
}

function AlertDetailRow({ alert }: { alert: Alert }) {
  return (
    // This <tr> is a sibling of the row it belongs to, so .tbl's nth-child(even)
    // stripes it on its own cadence and it can end up a different shade from its
    // parent row. The explicit background pins the pair together.
    <tr style={{ background: 'var(--surface-1)' }}>
      <td colSpan={7}>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px 24px' }}>
          <KV label="Full message">{alert.message}</KV>
          <KV label="Alert ID" mono>{alert.id}</KV>
          <KV label="Device ID" mono>{alert.device_id || '—'}</KV>
          <KV label="Type">{typeLabel(alert.type)}</KV>
          <KV label="Created">{formatDateTime(alert.created_at)}</KV>
          <KV label="Acknowledged">
            {alert.is_acknowledged
              ? `Yes${alert.acknowledged_by ? ` by ${alert.acknowledged_by}` : ''}`
              : 'No'}
          </KV>
        </div>
      </td>
    </tr>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export function AlertsPage() {
  const activeSiteId = useSiteStore((s) => s.activeSiteId);
  const addToast = useToastStore((s) => s.addToast);
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  // Filters
  const [severity, setSeverity] = useState<SeverityFilter>('all');
  const [alertType, setAlertType] = useState<TypeFilter>('all');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Pagination
  const [page, setPage] = useState(1);

  // Selection
  const [selected, setSelected] = useState<Set<string>>(new Set());

  // Expanded rows
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  // New alerts banner
  const [newAlertCount, setNewAlertCount] = useState(0);
  const tableRef = useRef<HTMLDivElement>(null);

  // Reset page when filters change
  const resetPage = useCallback(() => {
    setPage(1);
    setSelected(new Set());
  }, []);

  // Build query params
  const queryKey = ['alerts', activeSiteId, severity, alertType, status, dateFrom, dateTo, page];

  const { data, isLoading } = useQuery({
    queryKey,
    queryFn: async () => {
      if (!activeSiteId) return { alerts: [], total: 0 } as AlertsResponse;

      const params = new URLSearchParams();
      params.set('site_id', activeSiteId);
      params.set('limit', String(PER_PAGE));
      params.set('offset', String((page - 1) * PER_PAGE));

      if (severity !== 'all') params.set('severity', severity);
      if (alertType !== 'all') params.set('type', alertType);
      if (status === 'acknowledged') params.set('is_acknowledged', 'true');
      if (status === 'unacknowledged') params.set('is_acknowledged', 'false');
      if (dateFrom) params.set('from', dateFrom);
      if (dateTo) params.set('to', dateTo);

      return api.get<AlertsResponse>(`/alerts?${params.toString()}`);
    },
    enabled: !!activeSiteId,
  });

  // Fetch devices for name lookup
  const { data: devices = [] } = useQuery({
    queryKey: ['devices', activeSiteId],
    queryFn: () => api.get<Device[]>(`/devices?site_id=${activeSiteId}`),
    enabled: !!activeSiteId,
  });

  const deviceNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of devices) map.set(d.id, d.display_name);
    return map;
  }, [devices]);

  const alerts = data?.alerts ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PER_PAGE));

  // Real-time: listen for new alerts
  useEffect(() => {
    const unsub = adminWs.on('alert:created', () => {
      setNewAlertCount((prev) => prev + 1);
    });
    return unsub;
  }, []);

  const dismissBanner = useCallback(() => {
    setNewAlertCount(0);
    queryClient.invalidateQueries({ queryKey: ['alerts'] });
  }, [queryClient]);

  // Bulk acknowledge mutation
  const acknowledgeMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      await Promise.all(ids.map((id) => api.post(`/alerts/${id}/ack`)));
    },
    onSuccess: (_data, ids) => {
      addToast('success', `Acknowledged ${ids.length} alert(s)`);
      setSelected(new Set());
      queryClient.invalidateQueries({ queryKey: ['alerts'] });
    },
    onError: (err) => {
      addToast('error', err instanceof Error ? err.message : 'Acknowledge failed');
    },
  });

  // Selection helpers
  const unacknowledgedAlerts = alerts.filter((a) => !a.is_acknowledged);
  const allSelected = unacknowledgedAlerts.length > 0 && unacknowledgedAlerts.every((a) => selected.has(a.id));
  const someSelected = selected.size > 0 && !allSelected;

  const toggleAll = useCallback(() => {
    if (allSelected) {
      setSelected(new Set());
    } else {
      setSelected(new Set(unacknowledgedAlerts.map((a) => a.id)));
    }
  }, [allSelected, unacknowledgedAlerts]);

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

  const toggleExpand = useCallback((id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  // Filters active?
  const hasActiveFilters = severity !== 'all' || alertType !== 'all' || status !== 'all' || dateFrom || dateTo;

  const clearFilters = useCallback(() => {
    setSeverity('all');
    setAlertType('all');
    setStatus('all');
    setDateFrom('');
    setDateTo('');
    resetPage();
  }, [resetPage]);

  // No site
  if (!activeSiteId) {
    return (
      <div className="grid">
        <h1>Alerts</h1>
        <EmptyState
          icon={Bell}
          title="No site selected"
          description="Please select a site from the header to view alerts."
        />
      </div>
    );
  }

  return (
    <div className="grid">
      {/* Header */}
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <h1>Alerts</h1>
        {selected.size > 0 && (
          <div className="row" style={{ gap: 10 }}>
            <span className="sm t2">{selected.size} selected</span>
            <Button
              variant="secondary"
              loading={acknowledgeMutation.isPending}
              onClick={() => acknowledgeMutation.mutate(Array.from(selected))}
            >
              <CheckCircle2 />
              Acknowledge selected
            </Button>
          </div>
        )}
      </div>

      {/* New alerts banner */}
      {newAlertCount > 0 && (
        <button
          onClick={dismissBanner}
          className="btn"
          style={{ width: '100%', justifyContent: 'center', background: 'var(--info-bg)', borderColor: 'var(--info)', color: 'var(--info)' }}
        >
          <Bell />
          {newAlertCount} new alert{newAlertCount > 1 ? 's' : ''} available — click to refresh
        </button>
      )}

      {/* Filter bar */}
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        <select
          className="input"
          style={{ width: 'auto' }}
          aria-label="Filter by severity"
          value={severity}
          onChange={(e) => { setSeverity(e.target.value as SeverityFilter); resetPage(); }}
        >
          {SEVERITY_OPTIONS.map((opt) => (
            <option key={opt} value={opt}>{opt === 'all' ? 'All severity' : severityLabel(opt)}</option>
          ))}
        </select>

        <select
          className="input"
          style={{ width: 'auto' }}
          aria-label="Filter by type"
          value={alertType}
          onChange={(e) => { setAlertType(e.target.value as TypeFilter); resetPage(); }}
        >
          {TYPE_OPTIONS.map((opt) => (
            <option key={opt} value={opt}>{opt === 'all' ? 'All types' : typeLabel(opt)}</option>
          ))}
        </select>

        {/* Acknowledgement state — chips rather than a segmented box, so it
            matches the filter vocabulary used on the other list pages. */}
        {STATUS_OPTIONS.map((opt) => (
          <Chip key={opt} on={status === opt} onClick={() => { setStatus(opt); resetPage(); }}>
            {opt === 'all' ? 'All' : opt === 'unacknowledged' ? 'Unack' : 'Ack'}
          </Chip>
        ))}

        <input
          type="date"
          className="input"
          style={{ width: 'auto' }}
          aria-label="From date"
          value={dateFrom}
          onChange={(e) => { setDateFrom(e.target.value); resetPage(); }}
        />

        <input
          type="date"
          className="input"
          style={{ width: 'auto' }}
          aria-label="To date"
          value={dateTo}
          onChange={(e) => { setDateTo(e.target.value); resetPage(); }}
        />

        {hasActiveFilters && (
          <button className="btn sm" onClick={clearFilters}>
            <X />
            Clear
          </button>
        )}
      </div>

      {/* Loading */}
      {isLoading && <Spinner size="lg" label="Loading alerts" />}

      {/* Empty */}
      {!isLoading && alerts.length === 0 && (
        <EmptyState
          icon={Bell}
          title={hasActiveFilters ? 'No matching alerts' : 'No alerts'}
          description={
            hasActiveFilters
              ? 'Try adjusting your filters.'
              : 'No alerts have been recorded for this site yet.'
          }
          action={
            hasActiveFilters ? (
              <button className="btn" onClick={clearFilters}>Clear filters</button>
            ) : undefined
          }
        />
      )}

      {/* Table */}
      {!isLoading && alerts.length > 0 && (
        <div ref={tableRef}>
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
                    aria-label="Select all unacknowledged alerts"
                    style={{ cursor: 'pointer' }}
                  />
                </th>
                <th>Timestamp</th>
                <th>Severity</th>
                <th className="hidden md:table-cell">Device</th>
                <th className="hidden sm:table-cell">Type</th>
                <th>Message</th>
                <th style={{ width: 96 }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {alerts.map((alert) => {
                const isExpanded = expanded.has(alert.id);
                return (
                  <AlertRow
                    key={alert.id}
                    alert={alert}
                    isExpanded={isExpanded}
                    isSelected={selected.has(alert.id)}
                    onToggleExpand={() => toggleExpand(alert.id)}
                    onToggleSelect={() => toggleOne(alert.id)}
                    deviceName={alert.device_id ? deviceNameMap.get(alert.device_id) : undefined}
                    onNavigateDevice={alert.device_id ? () => navigate(`/devices/${alert.device_id}`) : undefined}
                  />
                );
              })}
            </tbody>
          </TableCard>
        </div>
      )}

      {/* Pagination */}
      {!isLoading && total > PER_PAGE && (
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span className="sm t2">
            Showing {(page - 1) * PER_PAGE + 1}-{Math.min(page * PER_PAGE, total)} of {total}
          </span>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn sm" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1}>
              <ChevronLeft />
              Prev
            </button>
            <span className="sm t2">{page} / {totalPages}</span>
            <button className="btn sm" onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page >= totalPages}>
              Next
              <ChevronRight />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Alert table row (extracted to keep main component lean)
// ---------------------------------------------------------------------------

interface AlertRowProps {
  alert: Alert;
  isExpanded: boolean;
  isSelected: boolean;
  onToggleExpand: () => void;
  onToggleSelect: () => void;
  deviceName?: string;
  onNavigateDevice?: () => void;
}

function AlertRow({ alert, isExpanded, isSelected, onToggleExpand, onToggleSelect, deviceName, onNavigateDevice }: AlertRowProps) {
  return (
    <>
      <tr
        className="click"
        onClick={onToggleExpand}
        // Matches the detail row below, so an expanded pair reads as one block
        // instead of two independently-zebra-striped rows.
        style={isExpanded ? { background: 'var(--surface-1)' } : undefined}
      >
        <td onClick={(e) => e.stopPropagation()}>
          {!alert.is_acknowledged && (
            <input
              type="checkbox"
              checked={isSelected}
              onChange={onToggleSelect}
              aria-label="Select alert"
              style={{ cursor: 'pointer' }}
            />
          )}
        </td>
        <td className="t3" title={formatDateTime(alert.created_at)}>
          {formatRelativeTime(alert.created_at)}
        </td>
        <td>
          <Badge variant={severityBadgeVariant(alert.severity)}>
            {severityLabel(alert.severity)}
          </Badge>
        </td>
        <td className="hidden md:table-cell" onClick={(e) => e.stopPropagation()}>
          {alert.device_id ? (
            onNavigateDevice ? (
              <button className="btn sm" onClick={onNavigateDevice} title={deviceName || alert.device_id}>
                <span style={{ maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {deviceName || alert.device_id.slice(0, 8)}
                </span>
              </button>
            ) : (
              <span className="sm t3 mono">{alert.device_id.slice(0, 8)}</span>
            )
          ) : (
            <span className="t2">—</span>
          )}
        </td>
        <td className="t3 hidden sm:table-cell">{typeLabel(alert.type)}</td>
        <td>
          <div style={{ maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {alert.message}
          </div>
        </td>
        <td>
          <div className="row" style={{ gap: 4 }}>
            {alert.is_acknowledged ? (
              <span className="row xs" style={{ gap: 4, color: 'var(--ok)' }}>
                <CheckCircle2 style={{ width: 13, height: 13 }} />
                Ack
              </span>
            ) : (
              <span className="row xs" style={{ gap: 4, color: 'var(--warn)' }}>
                <AlertTriangle style={{ width: 13, height: 13 }} />
                Open
              </span>
            )}
            {isExpanded ? (
              <ChevronUp style={{ color: 'var(--text-2)', marginLeft: 'auto' }} />
            ) : (
              <ChevronDown style={{ color: 'var(--text-2)', marginLeft: 'auto' }} />
            )}
          </div>
        </td>
      </tr>
      {isExpanded && <AlertDetailRow alert={alert} />}
    </>
  );
}
