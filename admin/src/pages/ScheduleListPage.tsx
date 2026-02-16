import { useState, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useSiteStore } from '../stores/site';
import { useToastStore } from '../stores/toast';
import { api } from '../lib/api';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Spinner } from '../components/ui/Spinner';
import { EmptyState } from '../components/ui/EmptyState';
import type { Schedule, ScheduleType } from '../lib/types';
import {
  Calendar,
  Plus,
  Play,
  Trash2,
  X,
} from 'lucide-react';

// ---------------------------------------------------------------------------
// Cron → human-readable helper
// ---------------------------------------------------------------------------

const DAY_NAMES: Record<string, string> = {
  '0': 'Sundays',
  '1': 'Mondays',
  '2': 'Tuesdays',
  '3': 'Wednesdays',
  '4': 'Thursdays',
  '5': 'Fridays',
  '6': 'Saturdays',
  '7': 'Sundays',
};

function formatHourMinute(hour: number, minute: number): string {
  const period = hour >= 12 ? 'PM' : 'AM';
  const h = hour % 12 || 12;
  const m = minute.toString().padStart(2, '0');
  return `${h}:${m} ${period}`;
}

export function cronToHuman(cron: string): string {
  const parts = cron.trim().split(/\s+/);
  if (parts.length !== 5) return cron;

  const [minute, hour, dom, , dow] = parts;

  // Parse minute and hour as numbers when possible
  const minuteNum = parseInt(minute, 10);
  const hourNum = parseInt(hour, 10);

  // Cannot humanize if minute or hour contain wildcards/ranges/steps
  if (isNaN(minuteNum) || isNaN(hourNum)) return cron;

  const timeStr = formatHourMinute(hourNum, minuteNum);

  // Daily at specific time: 0 9 * * *
  if (dom === '*' && dow === '*') {
    return `Daily at ${timeStr}`;
  }

  // Weekdays: 0 9 * * 1-5
  if (dom === '*' && dow === '1-5') {
    return `Weekdays at ${timeStr}`;
  }

  // Weekends: 0 10 * * 0,6
  if (dom === '*' && dow === '0,6') {
    return `Weekends at ${timeStr}`;
  }

  // Single day of week: 0 9 * * 1
  if (dom === '*' && /^[0-7]$/.test(dow)) {
    const dayName = DAY_NAMES[dow] || dow;
    return `${dayName} at ${timeStr}`;
  }

  // Day range like 1-5 already handled, try comma-separated days
  if (dom === '*' && /^[0-7](,[0-7])+$/.test(dow)) {
    const dayNames = dow.split(',').map((d) => DAY_NAMES[d] || d);
    return `${dayNames.join(', ')} at ${timeStr}`;
  }

  // Monthly on specific day: 0 9 1 * *
  const domNum = parseInt(dom, 10);
  if (!isNaN(domNum) && dow === '*') {
    const suffix = domNum === 1 ? 'st' : domNum === 2 ? 'nd' : domNum === 3 ? 'rd' : 'th';
    return `Monthly on the ${domNum}${suffix} at ${timeStr}`;
  }

  return cron;
}

// ---------------------------------------------------------------------------
// Type badge mapping
// ---------------------------------------------------------------------------

const TYPE_BADGE_VARIANT: Record<ScheduleType, 'info' | 'success' | 'warning' | 'danger' | 'neutral'> = {
  power: 'warning',
  content: 'info',
  playlist: 'success',
  maintenance: 'neutral',
  event: 'danger',
};

const SCHEDULE_TYPES: ScheduleType[] = ['power', 'content', 'playlist', 'maintenance', 'event'];

// ---------------------------------------------------------------------------
// Delete Confirmation Dialog
// ---------------------------------------------------------------------------

interface DeleteDialogProps {
  open: boolean;
  name: string;
  loading: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

function DeleteDialog({ open, name, loading, onConfirm, onCancel }: DeleteDialogProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/30" onClick={loading ? undefined : onCancel} />
      <div className="relative bg-white rounded-lg shadow-xl w-full max-w-sm mx-4">
        <div className="p-4">
          <h3 className="text-sm font-medium text-surface-900 mb-2">Delete Schedule</h3>
          <p className="text-[13px] text-surface-600">
            Are you sure you want to delete <span className="font-medium">{name}</span>?
            This action cannot be undone.
          </p>
        </div>
        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-surface-200">
          <Button variant="secondary" size="sm" onClick={onCancel} disabled={loading}>
            Cancel
          </Button>
          <Button variant="danger" size="sm" onClick={onConfirm} loading={loading}>
            <Trash2 className="h-3.5 w-3.5" />
            Delete
          </Button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Toggle Switch
// ---------------------------------------------------------------------------

interface ToggleSwitchProps {
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
}

function ToggleSwitch({ checked, disabled, onChange }: ToggleSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={onChange}
      className={`relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-offset-1 disabled:opacity-50 disabled:cursor-not-allowed ${
        checked ? 'bg-primary-600' : 'bg-surface-300'
      }`}
    >
      <span
        className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
          checked ? 'translate-x-4' : 'translate-x-0'
        }`}
      />
    </button>
  );
}

// ---------------------------------------------------------------------------
// Main: ScheduleListPage
// ---------------------------------------------------------------------------

export function ScheduleListPage() {
  const navigate = useNavigate();
  const activeSiteId = useSiteStore((s) => s.activeSiteId);
  const addToast = useToastStore((s) => s.addToast);
  const queryClient = useQueryClient();

  const [typeFilter, setTypeFilter] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Schedule | null>(null);

  // Fetch schedules
  const { data: schedules = [], isLoading } = useQuery({
    queryKey: ['schedules', activeSiteId],
    queryFn: () => api.get<Schedule[]>(`/schedules?site_id=${activeSiteId}`),
    enabled: !!activeSiteId,
  });

  // Toggle enabled mutation
  const toggleMutation = useMutation({
    mutationFn: (schedule: Schedule) => {
      const endpoint = schedule.is_enabled ? 'disable' : 'enable';
      return api.post<Schedule>(`/schedules/${schedule.id}/${endpoint}`);
    },
    onSuccess: (_data, schedule) => {
      const action = schedule.is_enabled ? 'disabled' : 'enabled';
      addToast('success', `Schedule ${action}`);
      queryClient.invalidateQueries({ queryKey: ['schedules', activeSiteId] });
    },
    onError: (err) => {
      addToast('error', err instanceof Error ? err.message : 'Toggle failed');
    },
  });

  // Execute now mutation
  const executeMutation = useMutation({
    mutationFn: (id: string) => api.post(`/schedules/${id}/execute`),
    onSuccess: () => {
      addToast('success', 'Schedule executed');
      queryClient.invalidateQueries({ queryKey: ['schedules', activeSiteId] });
    },
    onError: (err) => {
      addToast('error', err instanceof Error ? err.message : 'Execute failed');
    },
  });

  // Delete mutation
  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/schedules/${id}`),
    onSuccess: () => {
      addToast('success', 'Schedule deleted');
      setDeleteTarget(null);
      queryClient.invalidateQueries({ queryKey: ['schedules', activeSiteId] });
    },
    onError: (err) => {
      addToast('error', err instanceof Error ? err.message : 'Delete failed');
    },
  });

  // Filter
  const filtered = useMemo(() => {
    if (!typeFilter) return schedules;
    return schedules.filter((s) => s.type === typeFilter);
  }, [schedules, typeFilter]);

  const hasActiveFilters = !!typeFilter;

  const clearFilters = useCallback(() => {
    setTypeFilter('');
  }, []);

  // No site selected
  if (!activeSiteId) {
    return (
      <div>
        <h1 className="text-xl font-semibold text-surface-900 mb-4">Schedules</h1>
        <EmptyState
          icon={Calendar}
          title="No Site Selected"
          description="Please select a site from the header to view schedules."
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header row */}
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-surface-900">Schedules</h1>
        <Button size="sm" onClick={() => navigate('/schedules/new')}>
          <Plus className="h-3.5 w-3.5" />
          New Schedule
        </Button>
      </div>

      {/* Filter bar */}
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="h-8 w-[140px] px-2 rounded-md border border-surface-300 bg-white text-[13px] text-surface-600 focus:outline-none focus:ring-1 focus:ring-primary-500"
        >
          <option value="">All Types</option>
          {SCHEDULE_TYPES.map((t) => (
            <option key={t} value={t}>
              {t.charAt(0).toUpperCase() + t.slice(1)}
            </option>
          ))}
        </select>

        {hasActiveFilters && (
          <button
            onClick={clearFilters}
            className="h-8 px-2 inline-flex items-center gap-1 rounded-md text-[13px] text-surface-500 hover:text-surface-700 hover:bg-surface-100"
          >
            <X className="h-3.5 w-3.5" />
            Clear
          </button>
        )}

        <div className="flex-1" />

        <span className="text-[13px] text-surface-400">
          {filtered.length} schedule{filtered.length !== 1 ? 's' : ''}
        </span>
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
          icon={Calendar}
          title={hasActiveFilters ? 'No Matching Schedules' : 'No Schedules'}
          description={
            hasActiveFilters
              ? 'Try adjusting your filter.'
              : 'Schedules automate device actions on a cron timer — power on/off, content pushes, and more.'
          }
          action={
            hasActiveFilters ? (
              <button
                onClick={clearFilters}
                className="h-8 px-3 rounded-md border border-surface-300 text-[13px] text-surface-600 hover:bg-surface-50"
              >
                Clear filters
              </button>
            ) : (
              <Button size="sm" onClick={() => navigate('/schedules/new')}>
                <Plus className="h-3.5 w-3.5" />
                New Schedule
              </Button>
            )
          }
        />
      )}

      {/* Data table */}
      {!isLoading && filtered.length > 0 && (
        <div className="border border-surface-200 rounded-lg overflow-hidden bg-white">
          <table className="w-full">
            <thead className="bg-surface-50 border-b border-surface-200">
              <tr>
                <th className="px-3 py-2 text-left text-xs font-medium text-surface-500 uppercase tracking-wider">
                  Name
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-surface-500 uppercase tracking-wider w-[90px]">
                  Type
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-surface-500 uppercase tracking-wider hidden md:table-cell">
                  Target
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-surface-500 uppercase tracking-wider hidden lg:table-cell">
                  Schedule
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-surface-500 uppercase tracking-wider hidden xl:table-cell w-[140px]">
                  Next Run
                </th>
                <th className="px-3 py-2 text-center text-xs font-medium text-surface-500 uppercase tracking-wider w-[70px]">
                  Enabled
                </th>
                <th className="px-3 py-2 text-right text-xs font-medium text-surface-500 uppercase tracking-wider w-[120px]">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-100">
              {filtered.map((schedule) => (
                <tr
                  key={schedule.id}
                  onClick={() => navigate(`/schedules/${schedule.id}/edit`)}
                  className="hover:bg-surface-50 transition-colors cursor-pointer"
                >
                  <td className="px-3 py-2">
                    <div className="text-[13px] font-medium text-surface-900">{schedule.name}</div>
                    <div className="text-xs text-surface-400">{schedule.action}</div>
                  </td>
                  <td className="px-3 py-2">
                    <Badge variant={TYPE_BADGE_VARIANT[schedule.type]}>
                      {schedule.type}
                    </Badge>
                  </td>
                  <td className="px-3 py-2 hidden md:table-cell">
                    <span className="text-[13px] text-surface-600">
                      {schedule.target_type}
                    </span>
                    <span className="text-xs text-surface-400 ml-1">
                      ({schedule.target_ids.length})
                    </span>
                  </td>
                  <td className="px-3 py-2 hidden lg:table-cell">
                    <span className="text-[13px] text-surface-600">
                      {cronToHuman(schedule.cron_expression)}
                    </span>
                  </td>
                  <td className="px-3 py-2 hidden xl:table-cell">
                    <span className="text-[13px] text-surface-500">--</span>
                  </td>
                  <td className="px-3 py-2 text-center" onClick={(e) => e.stopPropagation()}>
                    <ToggleSwitch
                      checked={schedule.is_enabled}
                      disabled={toggleMutation.isPending}
                      onChange={() => toggleMutation.mutate(schedule)}
                    />
                  </td>
                  <td className="px-3 py-2 text-right" onClick={(e) => e.stopPropagation()}>
                    <div className="inline-flex items-center gap-1">
                      <button
                        onClick={() => executeMutation.mutate(schedule.id)}
                        disabled={executeMutation.isPending}
                        className="h-7 px-2 inline-flex items-center gap-1 rounded-md text-[13px] text-surface-600 hover:text-surface-900 hover:bg-surface-100"
                        title="Run Now"
                      >
                        <Play className="h-3 w-3" />
                        Run
                      </button>
                      <button
                        onClick={() => setDeleteTarget(schedule)}
                        className="h-7 px-2 inline-flex items-center rounded-md text-[13px] text-red-600 hover:text-red-700 hover:bg-red-50"
                        title="Delete"
                      >
                        <Trash2 className="h-3 w-3" />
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
      {!isLoading && filtered.length > 0 && filtered.length !== schedules.length && (
        <div className="text-[13px] text-surface-400">
          Showing {filtered.length} of {schedules.length} schedule(s)
        </div>
      )}

      {/* Delete dialog */}
      <DeleteDialog
        open={deleteTarget !== null}
        name={deleteTarget?.name ?? ''}
        loading={deleteMutation.isPending}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
