'use client';

import { useState, useEffect, useRef, useCallback } from 'react';

export interface PerformanceMetrics {
  timestamp: number;
  memoryMB: number | null;
  domNodes: number;
  fps: number;
  uptime: number;
}

export interface UsePerformanceMonitorOptions {
  enabled?: boolean;
  intervalMs?: number;
  onMetrics?: (metrics: PerformanceMetrics) => void;
}

/**
 * Lightweight performance monitor that periodically samples metrics.
 *
 * Designed for Chromium 56 — no optional chaining or nullish coalescing.
 * Uses `var` and `function()` patterns for maximum compatibility.
 */
export function usePerformanceMonitor(
  options?: UsePerformanceMonitorOptions
): PerformanceMetrics | null {
  var enabled =
    options && typeof options.enabled === 'boolean' ? options.enabled : true;
  var intervalMs =
    options && typeof options.intervalMs === 'number'
      ? options.intervalMs
      : 60000;
  var onMetrics =
    options && typeof options.onMetrics === 'function'
      ? options.onMetrics
      : null;

  var mountTimeRef = useRef<number>(Date.now());
  var fpsRef = useRef<number>(0);
  var rafIdRef = useRef<number>(0);
  var frameCountRef = useRef<number>(0);
  var lastFpsTimeRef = useRef<number>(0);
  var intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  var onMetricsRef = useRef(onMetrics);

  var [metrics, setMetrics] = useState<PerformanceMetrics | null>(null);

  // Keep callback ref current without causing effect re-runs
  onMetricsRef.current = onMetrics;

  var collectMetrics = useCallback(function (): PerformanceMetrics {
    // Memory (Chromium-only API)
    var memoryMB: number | null = null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    var perf = performance as any;
    if (perf && perf.memory && typeof perf.memory.usedJSHeapSize === 'number') {
      memoryMB = Math.round(perf.memory.usedJSHeapSize / 1048576);
    }

    // DOM node count
    var domNodes = 0;
    try {
      domNodes = document.querySelectorAll('*').length;
    } catch (_e) {
      domNodes = -1;
    }

    // Uptime in seconds
    var uptime = Math.round((Date.now() - mountTimeRef.current) / 1000);

    var collected: PerformanceMetrics = {
      timestamp: Date.now(),
      memoryMB: memoryMB,
      domNodes: domNodes,
      fps: fpsRef.current,
      uptime: uptime,
    };

    return collected;
  }, []);

  useEffect(
    function () {
      if (!enabled) {
        return;
      }

      // --- FPS sampling via requestAnimationFrame ---
      lastFpsTimeRef.current = performance.now();
      frameCountRef.current = 0;

      function measureFrame() {
        frameCountRef.current = frameCountRef.current + 1;
        var now = performance.now();
        var elapsed = now - lastFpsTimeRef.current;

        // Compute FPS every ~1 second
        if (elapsed >= 1000) {
          fpsRef.current = Math.round(
            (frameCountRef.current * 1000) / elapsed
          );
          frameCountRef.current = 0;
          lastFpsTimeRef.current = now;
        }

        rafIdRef.current = requestAnimationFrame(measureFrame);
      }

      rafIdRef.current = requestAnimationFrame(measureFrame);

      // --- Periodic metric collection ---
      function tick() {
        var m = collectMetrics();
        setMetrics(m);

        // Console log
        var memStr =
          m.memoryMB !== null ? String(m.memoryMB) + 'mb' : 'N/A';
        console.log(
          '[PerfMon] Memory: ' +
            memStr +
            ', DOM: ' +
            m.domNodes +
            ' nodes, FPS: ' +
            m.fps +
            ', Uptime: ' +
            m.uptime +
            's'
        );

        if (onMetricsRef.current) {
          try {
            onMetricsRef.current(m);
          } catch (_e) {
            // Callback errors should not break the monitor
          }
        }
      }

      // Collect an initial reading after a short delay to let FPS stabilize
      var initialTimeout = setTimeout(tick, 2000);
      intervalRef.current = setInterval(tick, intervalMs);

      return function () {
        cancelAnimationFrame(rafIdRef.current);
        clearTimeout(initialTimeout);
        if (intervalRef.current !== null) {
          clearInterval(intervalRef.current);
          intervalRef.current = null;
        }
      };
    },
    [enabled, intervalMs, collectMetrics]
  );

  return metrics;
}
