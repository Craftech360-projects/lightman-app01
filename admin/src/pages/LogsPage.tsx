import { useState, useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  FileText,
  Monitor,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { useSiteStore } from '../stores/site';
import { formatDateTime } from '../lib/utils';
import { Badge } from '../components/ui/Badge';
import { Spinner } from '../components/ui/Spinner';
import { EmptyState } from '../components/ui/EmptyState';
import { SearchInput, TableCard, Tabs } from '../components/ui/Controls';
import type { AuditLog, Device } from '../lib/types';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const PER_PAGE = 25;

type LogTab = 'audit' | 'device';

/**
 * Action families, not bare verbs.
 *
 * Audit actions follow an `entity.verb_snake_case` convention — 'auth.login',
 * 'device.agent_command', 'hilight.session_started' — and the server matches
 * `action` exactly. The old list ('create', 'login', …) therefore matched
 * nothing at all; every selection silently returned zero rows. These are sent
 * as `action_prefix`, which the server expands to `<family>.%`.
 */
const AUDIT_ACTION_OPTIONS = [
  'all',
  'auth',
  'device',
  'app',
  'content',
  'schedule',
  'lighting',
  'audio',
  'hilight',
  'system',
  'ip_portfolio',
] as const;

const AUDIT_ENTITY_OPTIONS = [
  'all',
  'device',
  'content',
  'playlist',
  'exhibition',
  'schedule',
  'user',
  'site',
  'alert',
] as const;

type AuditActionFilter = (typeof AUDIT_ACTION_OPTIONS)[number];
type AuditEntityFilter = (typeof AUDIT_ENTITY_OPTIONS)[number];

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

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function userInitial(name: string | undefined): string {
  if (!name) return '?';
  return name.charAt(0).toUpperCase();
}

// ---------------------------------------------------------------------------
// Response types
// ---------------------------------------------------------------------------

interface AuditLogsResponse {
  logs: AuditLog[];
  total: number;
  page: number;
  per_page: number;
}

// ---------------------------------------------------------------------------
// Audit log expanded detail
// ---------------------------------------------------------------------------

function AuditDetailRow({ log }: { log: AuditLog }) {
  return (
    // Explicit background — see the note on AlertsPage's AlertDetailRow: as a
    // sibling <tr> this gets its own nth-child zebra turn otherwise.
    <tr style={{ background: 'var(--surface-1)' }}>
      <td colSpan={6}>
        <div className="grid" style={{ gap: 10 }}>
          <div>
            <div className="lbl">Details (JSON)</div>
            <pre className="xs t3 mono" style={{
              marginTop: 4, padding: 8, borderRadius: 4, background: 'var(--bg)',
              border: '1px solid var(--border)', overflowX: 'auto', maxHeight: 192,
            }}>
              {log.details ? JSON.stringify(log.details, null, 2) : 'No details available'}
            </pre>
          </div>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '6px 24px' }}>
            <div>
              <div className="lbl">Log ID</div>
              <div className="sm t3 mono" style={{ wordBreak: 'break-all' }}>{log.id}</div>
            </div>
            <div>
              <div className="lbl">User ID</div>
              <div className="sm t3 mono" style={{ wordBreak: 'break-all' }}>{log.user_id || '—'}</div>
            </div>
          </div>
        </div>
      </td>
    </tr>
  );
}

// ---------------------------------------------------------------------------
// Audit Logs Tab
// ---------------------------------------------------------------------------

function AuditLogsTab({ siteId }: { siteId: string }) {
  const [action, setAction] = useState<AuditActionFilter>('all');
  const [entityType, setEntityType] = useState<AuditEntityFilter>('all');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const resetPage = useCallback(() => setPage(1), []);

  const { data, isLoading } = useQuery({
    queryKey: ['audit-logs', siteId, action, entityType, search, dateFrom, dateTo, page],
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set('site_id', siteId);
      params.set('page', String(page));
      params.set('per_page', String(PER_PAGE));

      if (action !== 'all') params.set('action_prefix', action);
      if (entityType !== 'all') params.set('entity_type', entityType);
      if (search) params.set('search', search);
      if (dateFrom) params.set('from', dateFrom);
      if (dateTo) params.set('to', dateTo);

      return api.get<AuditLogsResponse>(`/audit-logs?${params.toString()}`);
    },
    enabled: !!siteId,
  });

  const logs = data?.logs ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PER_PAGE));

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

  const hasActiveFilters = action !== 'all' || entityType !== 'all' || search || dateFrom || dateTo;

  const clearFilters = useCallback(() => {
    setAction('all');
    setEntityType('all');
    setSearch('');
    setDateFrom('');
    setDateTo('');
    resetPage();
  }, [resetPage]);

  return (
    <div className="grid">
      {/* Filter bar */}
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        <SearchInput
          value={search}
          onChange={(v) => { setSearch(v); resetPage(); }}
          placeholder="Search logs…"
          style={{ flex: '0 1 300px' }}
        />

        <select
          className="input"
          style={{ width: 'auto' }}
          aria-label="Filter by action"
          value={action}
          onChange={(e) => { setAction(e.target.value as AuditActionFilter); resetPage(); }}
        >
          {AUDIT_ACTION_OPTIONS.map((opt) => (
            <option key={opt} value={opt}>
              {opt === 'all' ? 'All actions' : `${capitalize(opt.replace('_', ' '))} actions`}
            </option>
          ))}
        </select>

        <select
          className="input"
          style={{ width: 'auto' }}
          aria-label="Filter by entity"
          value={entityType}
          onChange={(e) => { setEntityType(e.target.value as AuditEntityFilter); resetPage(); }}
        >
          {AUDIT_ENTITY_OPTIONS.map((opt) => (
            <option key={opt} value={opt}>{opt === 'all' ? 'All entities' : capitalize(opt)}</option>
          ))}
        </select>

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
      {isLoading && <Spinner size="lg" label="Loading audit logs" />}

      {/* Empty */}
      {!isLoading && logs.length === 0 && (
        <EmptyState
          icon={FileText}
          title={hasActiveFilters ? 'No matching logs' : 'No audit logs'}
          description={
            hasActiveFilters
              ? 'Try adjusting your search or filters.'
              : 'No audit logs have been recorded for this site yet.'
          }
          action={
            hasActiveFilters ? (
              <button className="btn" onClick={clearFilters}>Clear filters</button>
            ) : undefined
          }
        />
      )}

      {/* Table */}
      {!isLoading && logs.length > 0 && (
        <TableCard>
          <thead>
            <tr>
              <th>Timestamp</th>
              <th>User</th>
              <th>Action</th>
              <th className="hidden sm:table-cell">Entity type</th>
              <th className="hidden md:table-cell">Entity ID</th>
              <th style={{ width: 40 }} />
            </tr>
          </thead>
          <tbody>
            {logs.map((log) => {
              const isExpanded = expanded.has(log.id);
              return (
                <AuditLogRow
                  key={log.id}
                  log={log}
                  isExpanded={isExpanded}
                  onToggle={() => toggleExpand(log.id)}
                />
              );
            })}
          </tbody>
        </TableCard>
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
// Audit log row
// ---------------------------------------------------------------------------

interface AuditLogRowProps {
  log: AuditLog;
  isExpanded: boolean;
  onToggle: () => void;
}

function AuditLogRow({ log, isExpanded, onToggle }: AuditLogRowProps) {
  return (
    <>
      <tr
        className="click"
        onClick={onToggle}
        style={isExpanded ? { background: 'var(--surface-1)' } : undefined}
      >
        <td className="t3" title={formatDateTime(log.created_at)}>
          {formatRelativeTime(log.created_at)}
        </td>
        <td>
          <span className="row" style={{ gap: 8 }}>
            <span className="avatar" style={{ width: 24, height: 24, fontSize: 11 }}>
              {userInitial(log.user_name)}
            </span>
            <span style={{ maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {log.user_name || 'System'}
            </span>
          </span>
        </td>
        <td>
          <Badge variant="neutral">{capitalize(log.action)}</Badge>
        </td>
        <td className="t3 hidden sm:table-cell">
          {log.entity_type ? capitalize(log.entity_type) : '—'}
        </td>
        <td className="hidden md:table-cell">
          {log.entity_id ? (
            <span className="sm t2 mono">{log.entity_id.slice(0, 8)}</span>
          ) : (
            <span className="t2">—</span>
          )}
        </td>
        <td>
          {isExpanded
            ? <ChevronUp style={{ color: 'var(--text-2)' }} />
            : <ChevronDown style={{ color: 'var(--text-2)' }} />}
        </td>
      </tr>
      {isExpanded && <AuditDetailRow log={log} />}
    </>
  );
}

// ---------------------------------------------------------------------------
// Device Logs Tab
// ---------------------------------------------------------------------------

interface DeviceLog {
  id: string;
  level: 'info' | 'warn' | 'error' | 'debug';
  message: string;
  created_at: string;
}

type DeviceLogLevel = 'all' | 'error' | 'warn' | 'info' | 'debug';

const LEVEL_BADGE: Record<DeviceLog['level'], 'danger' | 'warning' | 'info' | 'neutral'> = {
  error: 'danger',
  warn: 'warning',
  info: 'info',
  debug: 'neutral',
};

function DeviceLogsTab({ siteId }: { siteId: string }) {
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [levelFilter, setLevelFilter] = useState<DeviceLogLevel>('all');

  const { data: devices, isLoading: devicesLoading } = useQuery({
    queryKey: ['devices', siteId],
    queryFn: () => api.get<Device[]>(`/devices?site_id=${siteId}`),
    enabled: !!siteId,
  });

  const { data: logs, isLoading: logsLoading } = useQuery({
    queryKey: ['device-logs', selectedDeviceId],
    queryFn: () => api.get<DeviceLog[]>(`/devices/${selectedDeviceId}/logs`),
    enabled: !!selectedDeviceId,
  });

  const filteredLogs =
    levelFilter === 'all'
      ? logs ?? []
      : (logs ?? []).filter((l) => l.level === levelFilter);

  return (
    <div className="grid">
      {/* Filter bar */}
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        <select
          className="input"
          style={{ width: 'auto', minWidth: 200 }}
          aria-label="Device"
          value={selectedDeviceId}
          onChange={(e) => setSelectedDeviceId(e.target.value)}
        >
          <option value="">Select a device…</option>
          {(devices ?? []).map((d) => (
            <option key={d.id} value={d.id}>{d.display_name}</option>
          ))}
        </select>

        <select
          className="input"
          style={{ width: 'auto' }}
          aria-label="Filter by level"
          value={levelFilter}
          onChange={(e) => setLevelFilter(e.target.value as DeviceLogLevel)}
        >
          <option value="all">All levels</option>
          <option value="error">Error</option>
          <option value="warn">Warn</option>
          <option value="info">Info</option>
          <option value="debug">Debug</option>
        </select>
      </div>

      {/* Loading devices */}
      {devicesLoading && <Spinner size="lg" label="Loading devices" />}

      {/* No device selected */}
      {!devicesLoading && !selectedDeviceId && (
        <EmptyState
          icon={Monitor}
          title="Select a device"
          description="Select a device to view its logs."
        />
      )}

      {/* Loading logs */}
      {selectedDeviceId && logsLoading && <Spinner size="lg" label="Loading logs" />}

      {/* No logs */}
      {selectedDeviceId && !logsLoading && filteredLogs.length === 0 && (
        <EmptyState
          icon={Monitor}
          title="No logs available"
          description="No logs available for this device."
        />
      )}

      {/* Logs table */}
      {selectedDeviceId && !logsLoading && filteredLogs.length > 0 && (
        <TableCard>
          <thead>
            <tr>
              <th style={{ width: 80 }}>Level</th>
              <th>Message</th>
              <th style={{ width: 160 }}>Timestamp</th>
            </tr>
          </thead>
          <tbody>
            {filteredLogs.map((log) => (
              <tr key={log.id}>
                <td>
                  <Badge variant={LEVEL_BADGE[log.level]}>{log.level.toUpperCase()}</Badge>
                </td>
                <td className="t3">{log.message}</td>
                <td className="sm t2" title={formatDateTime(log.created_at)}>
                  {formatRelativeTime(log.created_at)}
                </td>
              </tr>
            ))}
          </tbody>
        </TableCard>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main LogsPage
// ---------------------------------------------------------------------------

export function LogsPage() {
  const activeSiteId = useSiteStore((s) => s.activeSiteId);
  const [tab, setTab] = useState<LogTab>('audit');

  if (!activeSiteId) {
    return (
      <div className="grid">
        <h1>Logs</h1>
        <EmptyState
          icon={FileText}
          title="No site selected"
          description="Please select a site from the header to view logs."
        />
      </div>
    );
  }

  return (
    <div className="grid">
      <h1>Logs</h1>

      <Tabs
        active={tab}
        onChange={setTab}
        tabs={[
          { key: 'audit', label: <span className="row" style={{ gap: 6 }}><FileText />Audit logs</span> },
          { key: 'device', label: <span className="row" style={{ gap: 6 }}><Monitor />Device logs</span> },
        ]}
      />

      {/* Tab content */}
      {tab === 'audit' && <AuditLogsTab siteId={activeSiteId} />}
      {tab === 'device' && <DeviceLogsTab siteId={activeSiteId} />}
    </div>
  );
}
