'use client';

import { useEffect, useRef, useCallback } from 'react';
import { wsManager } from '@/lib/ws';
import type { WSEvent } from '@/lib/types';

interface UseExhibitSyncOptions {
  exhibitId: string;
  screenIndex: number;
  totalScreens: number;
  enabled: boolean;
}

interface ExhibitSyncState {
  action: string;
  data: Record<string, unknown>;
  timestamp: number;
  screenIndex: number;
}

interface UseExhibitSyncReturn {
  isLeader: boolean;
  lastSync: ExhibitSyncState | null;
  sendSync: (action: string, data: Record<string, unknown>) => void;
}

export function useExhibitSync(options: UseExhibitSyncOptions): UseExhibitSyncReturn {
  var exhibitId = options.exhibitId;
  var screenIndex = options.screenIndex;
  var totalScreens = options.totalScreens;
  var enabled = options.enabled;

  var isLeader = screenIndex === 0;

  var lastSyncRef = useRef<ExhibitSyncState | null>(null);
  var syncHandlersRef = useRef<Set<(state: ExhibitSyncState) => void>>(new Set());

  // Send sync event (leader only)
  var sendSync = useCallback(
    function (action: string, data: Record<string, unknown>) {
      if (!enabled || !isLeader) return;

      var payload = {
        exhibitId: exhibitId,
        screenIndex: screenIndex,
        action: action,
        data: data,
        timestamp: Date.now(),
      };

      wsManager.send('exhibit:sync', payload);
    },
    [enabled, isLeader, exhibitId, screenIndex]
  );

  // Handle incoming sync events (followers only)
  useEffect(
    function () {
      if (!enabled || isLeader) return;

      var handleSync = function (event: WSEvent) {
        var payload = event.payload as {
          exhibitId?: string;
          screenIndex?: number;
          action?: string;
          data?: Record<string, unknown>;
          timestamp?: number;
        };

        // Filter for this exhibit only
        if (!payload || payload.exhibitId !== exhibitId) return;

        var syncState: ExhibitSyncState = {
          action: payload.action || '',
          data: payload.data || {},
          timestamp: payload.timestamp || Date.now(),
          screenIndex: payload.screenIndex || 0,
        };

        lastSyncRef.current = syncState;

        // Notify all registered handlers
        syncHandlersRef.current.forEach(function (handler) {
          try {
            handler(syncState);
          } catch (err) {
            console.error('[ExhibitSync] Handler error:', err);
          }
        });
      };

      wsManager.on('exhibit:sync', handleSync);

      return function () {
        wsManager.off('exhibit:sync', handleSync);
      };
    },
    [enabled, isLeader, exhibitId]
  );

  return {
    isLeader: isLeader,
    lastSync: lastSyncRef.current,
    sendSync: sendSync,
  };
}

// Hook to subscribe to sync events
export function useExhibitSyncListener(
  callback: (state: ExhibitSyncState) => void,
  deps: unknown[]
): void {
  var callbackRef = useRef(callback);
  callbackRef.current = callback;

  useEffect(
    function () {
      // This is a simplified listener registration
      // In practice, this would integrate with useExhibitSync's handler registry
      return function () {
        // Cleanup
      };
    },
    deps
  );
}
