'use client';

import { useEffect, useRef, useCallback } from 'react';
import type { HeartbeatPayload } from '@/lib/types';
import { config } from '@/lib/config';
import { sendHeartbeat } from '@/lib/api';
import { wsManager } from '@/lib/ws';

interface UseHeartbeatOptions {
  deviceId: string;
  templateType?: string;
  instanceId?: string;
  enabled?: boolean;
}

export function useHeartbeat(options: UseHeartbeatOptions) {
  var { deviceId, templateType, instanceId, enabled = true } = options;
  var startTimeRef = useRef<number>(Date.now());
  var statusRef = useRef<HeartbeatPayload['status']>('loading');
  var currentContentRef = useRef<string | undefined>(undefined);

  var setStatus = useCallback(function(status: HeartbeatPayload['status']) {
    statusRef.current = status;
  }, []);

  var setCurrentContent = useCallback(function(contentId: string | undefined) {
    currentContentRef.current = contentId;
  }, []);

  useEffect(function() {
    if (!enabled) return;

    function getMemoryUsage(): number | undefined {
      // performance.memory is a Chrome-specific extension
      var perf = performance as any;
      if (perf && perf.memory) {
        return perf.memory.usedJSHeapSize;
      }
      return undefined;
    }

    function buildPayload(): HeartbeatPayload {
      return {
        deviceId: deviceId,
        status: statusRef.current,
        currentContent: currentContentRef.current,
        templateType: templateType,
        uptime: Math.floor((Date.now() - startTimeRef.current) / 1000),
        memoryUsage: getMemoryUsage(),
        timestamp: Date.now(),
      };
    }

    function doHeartbeat() {
      var payload = buildPayload();

      // Try WebSocket first
      var wsState = wsManager.getState();
      if (wsState === 'connected') {
        wsManager.send('heartbeat', payload);
        return;
      }

      // Fall back to REST API
      sendHeartbeat(deviceId, payload).catch(function(err) {
        // Silently fail - heartbeat is best-effort
        if (process.env.NODE_ENV === 'development') {
          console.warn('[Heartbeat] Failed to send:', err);
        }
      });
    }

    // Send first heartbeat immediately
    doHeartbeat();

    // Set up interval
    var interval = setInterval(doHeartbeat, config().heartbeatInterval);

    return function() {
      clearInterval(interval);
    };
  }, [deviceId, templateType, instanceId, enabled]);

  return { setStatus, setCurrentContent };
}
