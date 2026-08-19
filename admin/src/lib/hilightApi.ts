import { api, ApiError } from './api';
import type {
  HilightCapabilities,
  HilightGrant,
  HilightHolder,
  HilightLockState,
  HilightMode,
  HilightSessionRow,
} from './types';

/** Thrown when someone else holds the one session. Carries the holder so the
 *  UI can name them instead of showing a bare "409". */
export class HilightBusyError extends Error {
  readonly holder: HilightHolder | null;

  constructor(message: string, holder: HilightHolder | null) {
    super(message);
    this.name = 'HilightBusyError';
    this.holder = holder;
  }
}

function extractHolder(err: unknown): HilightHolder | null {
  if (!(err instanceof ApiError)) return null;
  const data = err.data as { session?: HilightHolder } | undefined;
  return data?.session ?? null;
}

export async function startHilightSession(
  deviceId: string,
  opts: { mode?: HilightMode; screenIndex?: number } = {}
): Promise<HilightGrant> {
  try {
    return await api.post<HilightGrant>(`/devices/${deviceId}/hilight/session`, {
      ...(opts.mode ? { mode: opts.mode } : {}),
      ...(opts.screenIndex !== undefined ? { screen_index: opts.screenIndex } : {}),
    });
  } catch (err) {
    if (err instanceof ApiError && err.code === 'HILIGHT_BUSY') {
      throw new HilightBusyError(err.message, extractHolder(err));
    }
    throw err;
  }
}

export function endHilightSession(deviceId: string): Promise<{ ended: boolean }> {
  return api.delete<{ ended: boolean }>(`/devices/${deviceId}/hilight/session`);
}

export function fetchHilightLock(): Promise<HilightLockState> {
  return api.get<HilightLockState>('/hilight/session');
}

export async function forceReleaseHilight(): Promise<{ released: boolean }> {
  try {
    return await api.post<{ released: boolean }>('/hilight/force-release');
  } catch (err) {
    if (err instanceof ApiError && err.code === 'HILIGHT_HOLDER_ACTIVE') {
      throw new HilightBusyError(err.message, extractHolder(err));
    }
    throw err;
  }
}

export function fetchHilightCapabilities(deviceId: string): Promise<HilightCapabilities> {
  return api.get<HilightCapabilities>(`/devices/${deviceId}/hilight/capabilities`);
}

export function fetchHilightHistory(deviceId: string, limit = 50): Promise<HilightSessionRow[]> {
  return api.get<HilightSessionRow[]>(`/devices/${deviceId}/hilight/sessions?limit=${limit}`);
}

/**
 * Push a file to the device's transfer directory.
 *
 * Goes over HTTP rather than the relay socket: a 100 MB body interleaved with
 * video would either stall the stream or overflow the socket buffer. The server
 * hands the agent a pointer and the agent collects the bytes itself.
 */
export function pushHilightFile(
  deviceId: string,
  file: File
): Promise<{ transfer_id: string; name: string; size: number; sha256: string }> {
  const form = new FormData();
  form.append('file', file);
  return api.upload(`/devices/${deviceId}/hilight/files`, form);
}

/** Ask the kiosk what it can see, without taking the lock. */
export function diagnoseHilight(
  deviceId: string,
  command:
    | 'hilight:status'
    | 'hilight:screens'
    | 'hilight:helper-install'
    | 'hilight:helper-status'
    | 'hilight:helper-restart'
    | 'hilight:abort'
): Promise<{ command: string; result: Record<string, unknown> }> {
  return api.post('/hilight/diagnose', { device_id: deviceId, command });
}
