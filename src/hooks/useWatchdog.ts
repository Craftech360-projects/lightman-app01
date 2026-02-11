'use client';

import { useState, useEffect, useRef, useCallback } from 'react';

// ==========================================
// Types
// ==========================================

interface UseWatchdogOptions {
  enabled?: boolean;
  maxConsoleErrors?: number;
  memoryLimitMB?: number;
  healthCheckIntervalMs?: number;
  autoReloadOnCrash?: boolean;
}

interface UseWatchdogResult {
  errorCount: number;
  memoryMB: number;
  isHealthy: boolean;
}

// ==========================================
// Constants
// ==========================================

var DEFAULT_MAX_ERRORS = 50;
var DEFAULT_MEMORY_LIMIT_MB = 180;
var DEFAULT_HEALTH_CHECK_INTERVAL = 30000;
var PREFIX = '[Watchdog]';

// ==========================================
// Memory helper (Chromium only)
// ==========================================

interface PerformanceMemory {
  usedJSHeapSize: number;
  totalJSHeapSize: number;
  jsHeapSizeLimit: number;
}

interface PerformanceWithMemory extends Performance {
  memory?: PerformanceMemory;
}

function getMemoryMB(): number {
  try {
    var perf = performance as PerformanceWithMemory;
    if (perf && perf.memory && typeof perf.memory.usedJSHeapSize === 'number') {
      return Math.round(perf.memory.usedJSHeapSize / (1024 * 1024));
    }
  } catch (_e) {
    // memory API not available
  }
  return 0;
}

// ==========================================
// Hook
// ==========================================

function useWatchdog(options?: UseWatchdogOptions): UseWatchdogResult {
  var opts = options || {};
  var enabled = opts.enabled !== undefined ? opts.enabled : true;
  var maxErrors = opts.maxConsoleErrors !== undefined ? opts.maxConsoleErrors : DEFAULT_MAX_ERRORS;
  var memoryLimit = opts.memoryLimitMB !== undefined ? opts.memoryLimitMB : DEFAULT_MEMORY_LIMIT_MB;
  var checkInterval = opts.healthCheckIntervalMs !== undefined ? opts.healthCheckIntervalMs : DEFAULT_HEALTH_CHECK_INTERVAL;
  var autoReload = opts.autoReloadOnCrash !== undefined ? opts.autoReloadOnCrash : true;

  var errorCountTuple = useState(0);
  var errorCount = errorCountTuple[0];
  var setErrorCount = errorCountTuple[1];

  var memoryMBTuple = useState(function () { return getMemoryMB(); });
  var memoryMB = memoryMBTuple[0];
  var setMemoryMB = memoryMBTuple[1];

  var isHealthyTuple = useState(true);
  var isHealthy = isHealthyTuple[0];
  var setIsHealthy = isHealthyTuple[1];

  var errorCountRef = useRef(0);
  var mountedRef = useRef(true);

  // Reload helper — wrapped in useCallback for stable reference
  var triggerReload = useCallback(function (reason: string) {
    if (!autoReload) {
      console.warn(PREFIX, 'Auto-reload disabled. Would reload due to:', reason);
      return;
    }
    console.warn(PREFIX, 'Reloading page:', reason);
    try {
      window.location.reload();
    } catch (_e) {
      // If reload fails, there is nothing more we can do
    }
  }, [autoReload]);

  useEffect(function () {
    if (!enabled) return;

    mountedRef.current = true;
    console.info(PREFIX, 'Started monitoring (maxErrors=' + maxErrors + ', memoryLimitMB=' + memoryLimit + ')');

    // --- Error listeners ---

    function handleError(_msg: string | Event) {
      errorCountRef.current = errorCountRef.current + 1;
      var count = errorCountRef.current;
      console.warn(PREFIX, 'Error captured (' + count + '/' + maxErrors + ')');

      if (mountedRef.current) {
        setErrorCount(count);
      }

      if (count >= maxErrors) {
        triggerReload('Error count exceeded threshold (' + count + '/' + maxErrors + ')');
      }
    }

    function handleUnhandledRejection(_event: PromiseRejectionEvent) {
      errorCountRef.current = errorCountRef.current + 1;
      var count = errorCountRef.current;
      console.warn(PREFIX, 'Unhandled rejection captured (' + count + '/' + maxErrors + ')');

      if (mountedRef.current) {
        setErrorCount(count);
      }

      if (count >= maxErrors) {
        triggerReload('Error count exceeded threshold after unhandled rejection (' + count + '/' + maxErrors + ')');
      }
    }

    // Use addEventListener so we don't clobber existing handlers
    window.addEventListener('error', handleError);
    window.addEventListener('unhandledrejection', handleUnhandledRejection);

    // --- Health check interval ---

    var intervalId = setInterval(function () {
      if (!mountedRef.current) return;

      var mem = getMemoryMB();
      setMemoryMB(mem);

      var healthy = errorCountRef.current < maxErrors;
      if (mem > 0 && mem >= memoryLimit) {
        healthy = false;
      }

      setIsHealthy(healthy);

      if (mem > 0) {
        console.info(PREFIX, 'Health check: memory=' + mem + 'MB, errors=' + errorCountRef.current + ', healthy=' + healthy);
      } else {
        console.info(PREFIX, 'Health check: errors=' + errorCountRef.current + ', healthy=' + healthy);
      }

      // Memory threshold exceeded
      if (mem > 0 && mem >= memoryLimit) {
        triggerReload('Memory limit exceeded (' + mem + 'MB / ' + memoryLimit + 'MB)');
      }
    }, checkInterval);

    // --- Cleanup ---

    return function () {
      mountedRef.current = false;
      window.removeEventListener('error', handleError);
      window.removeEventListener('unhandledrejection', handleUnhandledRejection);
      clearInterval(intervalId);
      console.info(PREFIX, 'Stopped monitoring');
    };
  }, [enabled, maxErrors, memoryLimit, checkInterval, triggerReload]);

  return {
    errorCount: errorCount,
    memoryMB: memoryMB,
    isHealthy: isHealthy,
  };
}

export { useWatchdog };
export type { UseWatchdogOptions, UseWatchdogResult };
