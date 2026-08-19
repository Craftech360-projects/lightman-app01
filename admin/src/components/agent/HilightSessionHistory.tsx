import { useQuery } from '@tanstack/react-query';
import { MonitorPlay } from 'lucide-react';
import { fetchHilightHistory } from '../../lib/hilightApi';
import { Spinner } from '../ui/Spinner';
import type { HilightSessionRow } from '../../lib/types';

/**
 * Who has driven this kiosk remotely, and what happened.
 *
 * Blocked attempts are included on purpose: a row saying "someone tried while
 * another session was open" is usually the whole answer to a support ticket.
 */
export function HilightSessionHistory({ deviceId }: { deviceId: string }) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['hilight', 'history', deviceId],
    queryFn: () => fetchHilightHistory(deviceId, 25),
    staleTime: 30_000,
    // Only super_admin / site_admin may read this; a 403 for everyone else is
    // expected, not a fault worth retrying.
    retry: false,
  });

  if (isError) return null;

  return (
    <div className="bryzos-card rounded-3xl p-4">
      <h3 className="text-xs font-medium text-surface-500 uppercase tracking-wider mb-3 flex items-center gap-2">
        <MonitorPlay className="h-3.5 w-3.5" />
        Remote Sessions
      </h3>

      {isLoading ? (
        <div className="flex items-center gap-2 text-[12px] text-surface-500">
          <Spinner size="sm" /> Loading…
        </div>
      ) : !data || data.length === 0 ? (
        <div className="text-[12px] text-surface-400">
          Nobody has controlled this device remotely yet.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[12px]">
            <thead>
              <tr className="text-[11px] text-surface-400 text-left">
                <th className="font-medium pb-2 pr-3">When</th>
                <th className="font-medium pb-2 pr-3">Who</th>
                <th className="font-medium pb-2 pr-3">Mode</th>
                <th className="font-medium pb-2 pr-3">Length</th>
                <th className="font-medium pb-2 pr-3 text-right">Frames</th>
                <th className="font-medium pb-2 pr-3 text-right">Data</th>
                <th className="font-medium pb-2">Ended</th>
              </tr>
            </thead>
            <tbody>
              {data.map((row) => (
                <tr key={row.id} className="border-t border-surface-100">
                  <td className="py-1.5 pr-3 whitespace-nowrap text-surface-700">
                    {new Date(row.started_at).toLocaleString()}
                  </td>
                  <td className="py-1.5 pr-3 text-surface-800" title={row.user_email || ''}>
                    {row.user_name || row.user_email || '—'}
                  </td>
                  <td className="py-1.5 pr-3 text-surface-600">
                    {row.mode === 'desktop' ? 'Desktop' : 'Chrome'}
                  </td>
                  <td className="py-1.5 pr-3 tabular-nums text-surface-600">
                    {formatDuration(row.duration_ms)}
                  </td>
                  <td className="py-1.5 pr-3 tabular-nums text-right text-surface-600">
                    {row.frame_count.toLocaleString()}
                    {row.dropped_frame_count > 0 && (
                      <span className="text-surface-400"> (−{row.dropped_frame_count})</span>
                    )}
                  </td>
                  <td className="py-1.5 pr-3 tabular-nums text-right text-surface-600">
                    {formatBytes(Number(row.bytes_sent) || 0)}
                  </td>
                  <td className="py-1.5 text-surface-600">{endReasonLabel(row)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function formatDuration(ms: number | null): string {
  if (!ms || ms < 0) return '—';
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function endReasonLabel(row: HilightSessionRow): string {
  if (row.status === 'blocked') return 'Blocked — already in use';
  switch (row.end_reason) {
    case 'user_ended':
      return 'Closed';
    case 'idle_timeout':
      return 'Idle 15 min';
    case 'admin_disconnect':
      return 'Admin dropped';
    case 'agent_disconnect':
      return 'Device offline';
    case 'agent_error':
      return 'No frames';
    case 'slow_admin':
      return 'Link too slow';
    case 'force_released':
      return 'Force-released';
    case 'connect_timeout':
      return 'Never connected';
    case 'server_restart':
      return 'Server restarted';
    default:
      return row.ended_at ? row.end_reason || 'Ended' : 'Running';
  }
}
