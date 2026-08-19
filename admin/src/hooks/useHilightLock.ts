import { useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchHilightLock } from '../lib/hilightApi';
import type { HilightLockState } from '../lib/types';

export const HILIGHT_LOCK_KEY = ['hilight', 'lock'] as const;

/**
 * Who holds the one server-wide HiLight session.
 *
 * Every consumer shares a single TanStack Query entry, so the device list, the
 * device detail page and the HiLight page together make ONE poll rather than
 * three — the same ref-counted spirit as useDeviceSyncTracking, but the query
 * cache already does the sharing for us.
 *
 * Polls at 10s: fast enough that two admins racing each other see the banner
 * before they both click, slow enough to be invisible at fleet scale.
 */
export function useHilightLock(options: { enabled?: boolean; intervalMs?: number } = {}) {
  const { enabled = true, intervalMs = 10_000 } = options;

  return useQuery<HilightLockState>({
    queryKey: HILIGHT_LOCK_KEY,
    queryFn: fetchHilightLock,
    enabled,
    refetchInterval: enabled ? intervalMs : false,
    // The lock changes under us constantly — a stale answer is worse than none.
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
}

/** Force an immediate re-read, e.g. right after starting or ending a session. */
export function useInvalidateHilightLock(): () => void {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: HILIGHT_LOCK_KEY });
  };
}
