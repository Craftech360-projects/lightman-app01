import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export type DeviceSyncPhase = 'idle' | 'syncing' | 'rendering' | 'live' | 'waiting' | 'failed';

export interface DeviceSyncStatus {
  deviceId: string;
  message: string;
  phase: DeviceSyncPhase;
  requestId: string | null;
  updatedAt: number;
}

interface DeviceSyncState {
  statuses: Record<string, DeviceSyncStatus>;
  clearDevices: (deviceIds: string[]) => void;
  handleAgentRefreshResult: (payload: Record<string, unknown>) => void;
  handleDisplayRendered: (payload: Record<string, unknown>) => void;
  markAgentOffline: (deviceIds: string[]) => void;
  markSyncing: (deviceIds: string[], requestId: string) => void;
}

const PHASE_RANK: Record<DeviceSyncPhase, number> = {
  idle: 0,
  waiting: 0,
  syncing: 1,
  rendering: 2,
  live: 3,
  failed: 3,
};

function normalizeDeviceIds(deviceIds: string[]): string[] {
  return Array.from(new Set(deviceIds.filter(Boolean)));
}

function shouldIgnoreMismatchedRequest(
  current: DeviceSyncStatus | undefined,
  requestId: string | null
): boolean {
  if (!current?.requestId || !requestId) return false;
  if (current.requestId === requestId) return false;
  return current.phase === 'syncing' || current.phase === 'rendering';
}

function upsertStatus(
  statuses: Record<string, DeviceSyncStatus>,
  deviceId: string,
  next: Omit<DeviceSyncStatus, 'updatedAt'>,
  force = false
): Record<string, DeviceSyncStatus> {
  const current = statuses[deviceId];
  if (!force && current?.requestId && next.requestId && current.requestId === next.requestId) {
    const currentRank = PHASE_RANK[current.phase];
    const nextRank = PHASE_RANK[next.phase];
    if (nextRank < currentRank) {
      return statuses;
    }
  }

  return {
    ...statuses,
    [deviceId]: {
      ...next,
      updatedAt: Date.now(),
    },
  };
}

export const useDeviceSyncStore = create<DeviceSyncState>()(
  persist(
    (set) => ({
      statuses: {},

      clearDevices: (deviceIds) =>
        set((state) => {
          const nextStatuses = { ...state.statuses };
          for (const deviceId of normalizeDeviceIds(deviceIds)) {
            delete nextStatuses[deviceId];
          }
          return { statuses: nextStatuses };
        }),

      handleAgentRefreshResult: (payload) =>
        set((state) => {
          const deviceId = typeof payload.deviceId === 'string' ? payload.deviceId : '';
          const requestId = typeof payload.requestId === 'string' && payload.requestId ? payload.requestId : null;
          const success = payload.success !== false;
          const changed = payload.changed !== false;
          const current = state.statuses[deviceId];

          if (!deviceId || shouldIgnoreMismatchedRequest(current, requestId)) {
            return state;
          }

          let statuses = state.statuses;

          if (!success) {
            const message = typeof payload.error === 'string' && payload.error
              ? payload.error
              : 'Update failed';
            statuses = upsertStatus(statuses, deviceId, {
              deviceId,
              message,
              phase: 'failed',
              requestId,
            }, true);
            return { statuses };
          }

          statuses = upsertStatus(statuses, deviceId, {
            deviceId,
            message: changed ? 'Rendering screen' : 'Live on screen',
            phase: changed ? 'rendering' : 'live',
            requestId,
          });

          return { statuses };
        }),

      handleDisplayRendered: (payload) =>
        set((state) => {
          const deviceId = typeof payload.deviceId === 'string' ? payload.deviceId : '';
          const requestId = typeof payload.requestId === 'string' && payload.requestId ? payload.requestId : null;
          const current = state.statuses[deviceId];

          if (!deviceId || shouldIgnoreMismatchedRequest(current, requestId)) {
            return state;
          }

          return {
            statuses: upsertStatus(state.statuses, deviceId, {
              deviceId,
              message: 'Live on screen',
              phase: 'live',
              requestId,
            }),
          };
        }),

      markAgentOffline: (deviceIds) =>
        set((state) => {
          let statuses = state.statuses;
          for (const deviceId of normalizeDeviceIds(deviceIds)) {
            statuses = upsertStatus(statuses, deviceId, {
              deviceId,
              message: 'Agent offline',
              phase: 'waiting',
              requestId: null,
            }, true);
          }
          return { statuses };
        }),

      markSyncing: (deviceIds, requestId) =>
        set((state) => {
          let statuses = state.statuses;
          for (const deviceId of normalizeDeviceIds(deviceIds)) {
            statuses = upsertStatus(statuses, deviceId, {
              deviceId,
              message: 'Syncing device',
              phase: 'syncing',
              requestId,
            });
          }
          return { statuses };
        }),
    }),
    {
      name: 'lightman-device-sync-statuses',
      partialize: (state) => ({ statuses: state.statuses }),
      storage: createJSONStorage(() => sessionStorage),
    }
  )
);
