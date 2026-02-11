'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { wsManager } from '@/lib/ws';
import { mqttManager } from '@/lib/mqtt';
import { config } from '@/lib/config';
import type { ConnectionState } from '@/lib/ws';

// ==========================================
// Types
// ==========================================

interface MemorySample {
  timestamp: number;
  usedMB: number;
  totalMB: number;
  limitMB: number;
}

interface DiagMetrics {
  // Device info
  userAgent: string;
  screenWidth: number;
  screenHeight: number;
  devicePixelRatio: number;
  platform: string;
  tizenVersion: string;
  chromiumVersion: string;
  currentUrl: string;

  // Performance
  usedHeapMB: number;
  totalHeapMB: number;
  heapLimitMB: number;
  memoryAvailable: boolean;
  domNodeCount: number;
  fps: number;
  pageLoadTimeMs: number;

  // Connections
  wsState: ConnectionState;
  mqttConnected: boolean;
  serverReachable: boolean | null;

  // Timestamps
  lastRefresh: number;
  uptimeSeconds: number;
}

// ==========================================
// Template Registry
// ==========================================

var TEMPLATES = [
  { slug: 'video-loop', label: 'TPL-08 Video Loop' },
  { slug: 'video-loop-idle', label: 'TPL-08i Video Loop + Idle' },
  { slug: 'slideshow', label: 'TPL-01 Slideshow' },
  { slug: 'slideshow-idle', label: 'TPL-01i Slideshow + Idle' },
  { slug: 'monophone-audio', label: 'TPL-03 Monophone Audio' },
  { slug: 'button-audio', label: 'TPL-04 Button Select Audio' },
  { slug: 'video-sync', label: 'TPL-05 Video + Monophone Sync' },
  { slug: 'nav-map', label: 'TPL-06 Navigation Map' },
  { slug: 'touch-scroll', label: 'TPL-07 Touch Scroll' },
  { slug: 'media-explorer', label: 'TPL-02 Media Explorer' },
  { slug: 'proximity', label: 'TPL-09 Proximity Trigger' },
  { slug: 'multi-screen', label: 'TPL-10 Multi-Screen Exhibit' },
];

// ==========================================
// Helpers
// ==========================================

function toMB(bytes: number): number {
  return Math.round((bytes / 1048576) * 100) / 100;
}

function formatTime(ms: number): string {
  var secs = Math.floor(ms / 1000);
  var mins = Math.floor(secs / 60);
  var hrs = Math.floor(mins / 60);
  var days = Math.floor(hrs / 24);

  if (days > 0) {
    return days + 'd ' + (hrs % 24) + 'h ' + (mins % 60) + 'm';
  }
  if (hrs > 0) {
    return hrs + 'h ' + (mins % 60) + 'm ' + (secs % 60) + 's';
  }
  if (mins > 0) {
    return mins + 'm ' + (secs % 60) + 's';
  }
  return secs + 's';
}

function parseUA(ua: string): { tizen: string; chromium: string; platform: string } {
  var tizenMatch = ua.match(/Tizen\s+([\d.]+)/);
  var chromiumMatch = ua.match(/Chrome\/([\d.]+)/) || ua.match(/Chromium\/([\d.]+)/);

  var platform = 'Unknown';
  if (ua.indexOf('Tizen') !== -1) {
    platform = 'Tizen (Samsung Smart Signage)';
  } else if (ua.indexOf('webOS') !== -1) {
    platform = 'webOS (LG)';
  } else if (ua.indexOf('Windows') !== -1) {
    platform = 'Windows';
  } else if (ua.indexOf('Android') !== -1) {
    platform = 'Android';
  } else if (ua.indexOf('Linux') !== -1) {
    platform = 'Linux';
  } else if (ua.indexOf('Mac') !== -1) {
    platform = 'macOS';
  }

  return {
    tizen: tizenMatch ? tizenMatch[1] : 'N/A',
    chromium: chromiumMatch ? chromiumMatch[1] : 'N/A',
    platform: platform,
  };
}

function getTimestamp(): string {
  var d = new Date();
  var h = d.getHours().toString();
  var m = d.getMinutes().toString();
  var s = d.getSeconds().toString();
  if (h.length < 2) h = '0' + h;
  if (m.length < 2) m = '0' + m;
  if (s.length < 2) s = '0' + s;
  return h + ':' + m + ':' + s;
}

// ==========================================
// Styles
// ==========================================

var styles: Record<string, React.CSSProperties> = {
  container: {
    backgroundColor: '#0a0a0a',
    color: '#00ff41',
    fontFamily: '"Courier New", Courier, monospace',
    padding: '16px',
    minHeight: '100vh',
    fontSize: '13px',
    lineHeight: '1.5',
    transform: 'translateZ(0)',
    overflow: 'auto',
  },
  header: {
    borderBottom: '1px solid #333',
    paddingBottom: '12px',
    marginBottom: '16px',
  },
  title: {
    fontSize: '20px',
    fontWeight: 'bold',
    color: '#00ff41',
    margin: 0,
    fontFamily: '"Courier New", Courier, monospace',
  },
  subtitle: {
    color: '#666',
    fontSize: '11px',
    marginTop: '4px',
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: '16px',
    marginBottom: '16px',
  },
  section: {
    border: '1px solid #333',
    borderRadius: '4px',
    padding: '12px',
    backgroundColor: '#111',
  },
  sectionTitle: {
    fontSize: '14px',
    fontWeight: 'bold',
    color: '#0af',
    marginBottom: '8px',
    borderBottom: '1px solid #222',
    paddingBottom: '4px',
    fontFamily: '"Courier New", Courier, monospace',
  },
  row: {
    display: 'flex',
    justifyContent: 'space-between',
    marginBottom: '4px',
  },
  label: {
    color: '#888',
  },
  value: {
    color: '#fff',
    textAlign: 'right' as const,
    maxWidth: '60%',
    wordBreak: 'break-all' as const,
  },
  progressContainer: {
    height: '8px',
    backgroundColor: '#222',
    borderRadius: '4px',
    marginTop: '4px',
    marginBottom: '8px',
    overflow: 'hidden',
  },
  statusDot: {
    display: 'inline-block',
    width: '8px',
    height: '8px',
    borderRadius: '50%',
    marginRight: '6px',
    transform: 'translateZ(0)',
  },
  button: {
    backgroundColor: '#222',
    color: '#00ff41',
    border: '1px solid #444',
    borderRadius: '4px',
    padding: '8px 16px',
    fontFamily: '"Courier New", Courier, monospace',
    fontSize: '12px',
    cursor: 'pointer',
    marginRight: '8px',
    marginBottom: '8px',
  },
  templateLink: {
    display: 'block',
    color: '#0af',
    textDecoration: 'none',
    padding: '4px 0',
    fontSize: '12px',
    borderBottom: '1px solid #1a1a1a',
  },
  timelineContainer: {
    height: '80px',
    display: 'flex',
    alignItems: 'flex-end',
    gap: '1px',
    backgroundColor: '#0a0a0a',
    padding: '4px',
    border: '1px solid #222',
    borderRadius: '4px',
  },
  fullWidth: {
    gridColumn: '1 / -1',
  },
  uaString: {
    color: '#666',
    fontSize: '10px',
    wordBreak: 'break-all' as const,
    marginTop: '8px',
    lineHeight: '1.3',
  },
};

// ==========================================
// Component
// ==========================================

export function DiagnosticsPage() {
  var pageLoadTime = useRef(Date.now());
  var fpsFrameCount = useRef(0);
  var fpsLastTime = useRef(performance.now());
  var rafId = useRef(0);

  var [metrics, setMetrics] = useState<DiagMetrics>({
    userAgent: '',
    screenWidth: 0,
    screenHeight: 0,
    devicePixelRatio: 1,
    platform: 'Unknown',
    tizenVersion: 'N/A',
    chromiumVersion: 'N/A',
    currentUrl: '',
    usedHeapMB: 0,
    totalHeapMB: 0,
    heapLimitMB: 0,
    memoryAvailable: false,
    domNodeCount: 0,
    fps: 0,
    pageLoadTimeMs: 0,
    wsState: 'disconnected',
    mqttConnected: false,
    serverReachable: null,
    lastRefresh: Date.now(),
    uptimeSeconds: 0,
  });

  var [memorySamples, setMemorySamples] = useState<MemorySample[]>([]);
  var [gcAvailable, setGcAvailable] = useState(false);
  var [clearingCache, setClearingCache] = useState(false);

  // FPS counter via requestAnimationFrame
  var fpsCallback = useCallback(function () {
    fpsFrameCount.current = fpsFrameCount.current + 1;
    rafId.current = requestAnimationFrame(fpsCallback);
  }, []);

  // Collect all metrics
  var collectMetrics = useCallback(function (): DiagMetrics {
    var ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    var parsed = parseUA(ua);

    // Memory (Chromium-only API)
    var memAvailable = false;
    var usedMB = 0;
    var totalMB = 0;
    var limitMB = 0;

    var perf = performance as unknown as Record<string, unknown>;
    var mem = perf.memory as { usedJSHeapSize: number; totalJSHeapSize: number; jsHeapSizeLimit: number } | undefined;
    if (mem && typeof mem.usedJSHeapSize === 'number') {
      memAvailable = true;
      usedMB = toMB(mem.usedJSHeapSize);
      totalMB = toMB(mem.totalJSHeapSize);
      limitMB = toMB(mem.jsHeapSizeLimit);
    }

    // DOM node count
    var domCount = 0;
    try {
      domCount = document.querySelectorAll('*').length;
    } catch (_e) {
      // ignore
    }

    // FPS calculation
    var now = performance.now();
    var elapsed = now - fpsLastTime.current;
    var fps = 0;
    if (elapsed > 0) {
      fps = Math.round((fpsFrameCount.current / elapsed) * 1000);
    }
    fpsFrameCount.current = 0;
    fpsLastTime.current = now;

    // Page load time
    var loadTime = 0;
    var timing = performance.timing;
    if (timing && timing.loadEventEnd > 0 && timing.navigationStart > 0) {
      loadTime = timing.loadEventEnd - timing.navigationStart;
    }

    // Connection states
    var wsState: ConnectionState = 'disconnected';
    try {
      wsState = wsManager.getState();
    } catch (_e) {
      // ignore
    }

    var mqttConn = false;
    try {
      mqttConn = mqttManager.isConnected();
    } catch (_e) {
      // ignore
    }

    return {
      userAgent: ua,
      screenWidth: typeof window !== 'undefined' ? window.innerWidth : 0,
      screenHeight: typeof window !== 'undefined' ? window.innerHeight : 0,
      devicePixelRatio: typeof window !== 'undefined' ? window.devicePixelRatio : 1,
      platform: parsed.platform,
      tizenVersion: parsed.tizen,
      chromiumVersion: parsed.chromium,
      currentUrl: typeof window !== 'undefined' ? window.location.href : '',
      usedHeapMB: usedMB,
      totalHeapMB: totalMB,
      heapLimitMB: limitMB,
      memoryAvailable: memAvailable,
      domNodeCount: domCount,
      fps: fps,
      pageLoadTimeMs: loadTime,
      wsState: wsState,
      mqttConnected: mqttConn,
      serverReachable: null, // checked async separately
      lastRefresh: Date.now(),
      uptimeSeconds: Math.floor((Date.now() - pageLoadTime.current) / 1000),
    };
  }, []);

  // Check server reachability
  var checkServer = useCallback(function () {
    var apiUrl = '';
    try {
      apiUrl = config().apiUrl;
    } catch (_e) {
      apiUrl = 'http://localhost:3001/api';
    }

    var url = apiUrl + '/health';

    fetch(url, { method: 'GET', cache: 'no-store' })
      .then(function (res) {
        setMetrics(function (prev) {
          return Object.assign({}, prev, { serverReachable: res.ok });
        });
      })
      .catch(function () {
        setMetrics(function (prev) {
          return Object.assign({}, prev, { serverReachable: false });
        });
      });
  }, []);

  // Initialize
  useEffect(function () {
    // Check GC availability
    var win = window as unknown as Record<string, unknown>;
    setGcAvailable(typeof win.gc === 'function');

    // Start FPS counter
    rafId.current = requestAnimationFrame(fpsCallback);

    // Metrics refresh every 2 seconds
    var metricsInterval = setInterval(function () {
      var m = collectMetrics();
      setMetrics(function (prev) {
        return Object.assign({}, prev, m);
      });
    }, 2000);

    // Memory sampling every 5 seconds (for timeline)
    var memoryInterval = setInterval(function () {
      var perf = performance as unknown as Record<string, unknown>;
      var mem = perf.memory as { usedJSHeapSize: number; totalJSHeapSize: number; jsHeapSizeLimit: number } | undefined;
      if (mem && typeof mem.usedJSHeapSize === 'number') {
        var sample: MemorySample = {
          timestamp: Date.now(),
          usedMB: toMB(mem.usedJSHeapSize),
          totalMB: toMB(mem.totalJSHeapSize),
          limitMB: toMB(mem.jsHeapSizeLimit),
        };
        setMemorySamples(function (prev) {
          var next = prev.concat([sample]);
          // Keep last 60 samples (5 minutes)
          if (next.length > 60) {
            next = next.slice(next.length - 60);
          }
          return next;
        });
      }
    }, 5000);

    // Server check every 10 seconds
    checkServer();
    var serverInterval = setInterval(checkServer, 10000);

    // Initial collect
    var initial = collectMetrics();
    setMetrics(function (prev) {
      return Object.assign({}, prev, initial);
    });

    return function () {
      clearInterval(metricsInterval);
      clearInterval(memoryInterval);
      clearInterval(serverInterval);
      cancelAnimationFrame(rafId.current);
    };
  }, [fpsCallback, collectMetrics, checkServer]);

  // ========================================
  // Handlers
  // ========================================

  function handleForceGC() {
    var win = window as unknown as Record<string, unknown>;
    if (typeof win.gc === 'function') {
      (win.gc as () => void)();
    }
  }

  function handleClearCache() {
    setClearingCache(true);

    var promises: Promise<unknown>[] = [];

    // Clear IndexedDB databases
    if (typeof indexedDB !== 'undefined' && typeof indexedDB.databases === 'function') {
      var dbPromise = indexedDB.databases().then(function (dbs) {
        var delPromises = dbs.map(function (db) {
          if (db.name) {
            return new Promise(function (resolve, reject) {
              var req = indexedDB.deleteDatabase(db.name as string);
              req.onsuccess = function () { resolve(undefined); };
              req.onerror = function () { reject(req.error); };
            });
          }
          return Promise.resolve();
        });
        return Promise.all(delPromises);
      });
      promises.push(dbPromise);
    }

    // Clear Cache API
    if (typeof caches !== 'undefined') {
      var cachePromise = caches.keys().then(function (names) {
        return Promise.all(
          names.map(function (name) {
            return caches.delete(name);
          })
        );
      });
      promises.push(cachePromise);
    }

    Promise.all(promises)
      .then(function () {
        setClearingCache(false);
      })
      .catch(function (err) {
        console.error('[Diagnostics] Cache clear error:', err);
        setClearingCache(false);
      });
  }

  // ========================================
  // Render helpers
  // ========================================

  function renderStatusDot(active: boolean) {
    return (
      <span
        style={Object.assign({}, styles.statusDot, {
          backgroundColor: active ? '#00ff41' : '#ff3333',
        })}
      />
    );
  }

  function renderConnectionState(state: ConnectionState) {
    var colorMap: Record<ConnectionState, string> = {
      connected: '#00ff41',
      connecting: '#ffaa00',
      reconnecting: '#ffaa00',
      disconnected: '#ff3333',
    };
    return (
      <span style={{ color: colorMap[state] || '#888' }}>
        {state.toUpperCase()}
      </span>
    );
  }

  function renderProgressBar(value: number, max: number, color: string) {
    var pct = max > 0 ? Math.min((value / max) * 100, 100) : 0;
    return (
      <div style={styles.progressContainer}>
        <div
          style={{
            height: '100%',
            width: pct + '%',
            backgroundColor: color,
            borderRadius: '4px',
            transition: 'width 0.3s',
            transform: 'translateZ(0)',
          }}
        />
      </div>
    );
  }

  function renderMemoryTimeline() {
    if (memorySamples.length < 2) {
      return (
        <div style={{ color: '#666', fontSize: '11px', padding: '20px 0', textAlign: 'center' }}>
          Collecting memory samples... ({memorySamples.length}/2 minimum)
        </div>
      );
    }

    // Determine max for scaling
    var maxUsed = 0;
    for (var i = 0; i < memorySamples.length; i++) {
      if (memorySamples[i].usedMB > maxUsed) {
        maxUsed = memorySamples[i].usedMB;
      }
    }
    var scaleMax = maxUsed * 1.2;
    if (scaleMax < 1) scaleMax = 1;

    // Detect trend (linear regression on last 12 samples)
    var recentCount = Math.min(memorySamples.length, 12);
    var recentSlice = memorySamples.slice(memorySamples.length - recentCount);
    var sumX = 0;
    var sumY = 0;
    var sumXY = 0;
    var sumXX = 0;
    for (var j = 0; j < recentSlice.length; j++) {
      sumX = sumX + j;
      sumY = sumY + recentSlice[j].usedMB;
      sumXY = sumXY + (j * recentSlice[j].usedMB);
      sumXX = sumXX + (j * j);
    }
    var n = recentSlice.length;
    var slope = (n * sumXY - sumX * sumY) / (n * sumXX - sumX * sumX);
    var trending = slope > 0.05; // >50KB/sample = upward trend

    var barWidth = Math.max(Math.floor((100 / 60)), 1);

    return (
      <div>
        <div style={styles.timelineContainer}>
          {memorySamples.map(function (sample, idx) {
            var heightPct = scaleMax > 0 ? (sample.usedMB / scaleMax) * 100 : 0;
            var barColor = trending && idx >= memorySamples.length - recentCount ? '#ff6600' : '#00ff41';
            return (
              <div
                key={idx}
                style={{
                  width: barWidth + '%',
                  minWidth: '2px',
                  height: heightPct + '%',
                  backgroundColor: barColor,
                  borderRadius: '1px 1px 0 0',
                  transform: 'translateZ(0)',
                  flexShrink: 0,
                }}
                title={sample.usedMB + ' MB at ' + new Date(sample.timestamp).toLocaleTimeString()}
              />
            );
          })}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '4px', fontSize: '10px', color: '#666' }}>
          <span>
            {memorySamples.length > 0
              ? new Date(memorySamples[0].timestamp).toLocaleTimeString()
              : ''}
          </span>
          <span>
            {trending
              ? '[ TRENDING UP ]'
              : '[ STABLE ]'}
          </span>
          <span>
            {memorySamples.length > 0
              ? new Date(memorySamples[memorySamples.length - 1].timestamp).toLocaleTimeString()
              : ''}
          </span>
        </div>
        {trending && (
          <div style={{ color: '#ff6600', fontSize: '11px', marginTop: '4px' }}>
            WARNING: Memory usage trending upward (slope: +{slope.toFixed(3)} MB/sample)
          </div>
        )}
      </div>
    );
  }

  // ========================================
  // Main Render
  // ========================================

  return (
    <div style={styles.container}>
      {/* Header */}
      <div style={styles.header}>
        <h1 style={styles.title}>LIGHTMAN DIAGNOSTICS</h1>
        <div style={styles.subtitle}>
          Last refresh: {getTimestamp()} | Uptime: {formatTime(metrics.uptimeSeconds * 1000)} | Samples: {memorySamples.length}/60
        </div>
      </div>

      {/* 2-column grid */}
      <div style={styles.grid}>

        {/* Device Info */}
        <div style={styles.section}>
          <div style={styles.sectionTitle}>DEVICE INFO</div>
          <div style={styles.row}>
            <span style={styles.label}>Platform</span>
            <span style={styles.value}>{metrics.platform}</span>
          </div>
          <div style={styles.row}>
            <span style={styles.label}>Tizen Version</span>
            <span style={styles.value}>{metrics.tizenVersion}</span>
          </div>
          <div style={styles.row}>
            <span style={styles.label}>Chromium Version</span>
            <span style={styles.value}>{metrics.chromiumVersion}</span>
          </div>
          <div style={styles.row}>
            <span style={styles.label}>Screen Resolution</span>
            <span style={styles.value}>
              {metrics.screenWidth} x {metrics.screenHeight} @{metrics.devicePixelRatio}x
            </span>
          </div>
          <div style={styles.row}>
            <span style={styles.label}>Current URL</span>
            <span style={styles.value}>{metrics.currentUrl}</span>
          </div>
          <div style={styles.uaString}>
            UA: {metrics.userAgent}
          </div>
        </div>

        {/* Performance */}
        <div style={styles.section}>
          <div style={styles.sectionTitle}>PERFORMANCE</div>
          {metrics.memoryAvailable ? (
            <div>
              <div style={styles.row}>
                <span style={styles.label}>Used Heap</span>
                <span style={styles.value}>{metrics.usedHeapMB} MB</span>
              </div>
              {renderProgressBar(metrics.usedHeapMB, metrics.heapLimitMB, '#00ff41')}

              <div style={styles.row}>
                <span style={styles.label}>Total Heap</span>
                <span style={styles.value}>{metrics.totalHeapMB} MB</span>
              </div>
              {renderProgressBar(metrics.totalHeapMB, metrics.heapLimitMB, '#0af')}

              <div style={styles.row}>
                <span style={styles.label}>Heap Limit</span>
                <span style={styles.value}>{metrics.heapLimitMB} MB</span>
              </div>
            </div>
          ) : (
            <div style={{ color: '#666', fontSize: '11px', marginBottom: '8px' }}>
              performance.memory not available (Chromium-only API)
            </div>
          )}
          <div style={styles.row}>
            <span style={styles.label}>DOM Nodes</span>
            <span style={styles.value}>{metrics.domNodeCount}</span>
          </div>
          <div style={styles.row}>
            <span style={styles.label}>FPS</span>
            <span style={{ color: metrics.fps > 30 ? '#00ff41' : metrics.fps > 15 ? '#ffaa00' : '#ff3333' }}>
              {metrics.fps}
            </span>
          </div>
          <div style={styles.row}>
            <span style={styles.label}>Page Load</span>
            <span style={styles.value}>
              {metrics.pageLoadTimeMs > 0 ? metrics.pageLoadTimeMs + ' ms' : 'Measuring...'}
            </span>
          </div>
        </div>

        {/* Connection Status */}
        <div style={styles.section}>
          <div style={styles.sectionTitle}>CONNECTIONS</div>
          <div style={styles.row}>
            <span style={styles.label}>
              {renderStatusDot(metrics.wsState === 'connected')}
              WebSocket
            </span>
            <span style={styles.value}>
              {renderConnectionState(metrics.wsState)}
            </span>
          </div>
          <div style={styles.row}>
            <span style={styles.label}>
              {renderStatusDot(metrics.mqttConnected)}
              MQTT
            </span>
            <span style={styles.value}>
              <span style={{ color: metrics.mqttConnected ? '#00ff41' : '#ff3333' }}>
                {metrics.mqttConnected ? 'CONNECTED' : 'DISCONNECTED'}
              </span>
            </span>
          </div>
          <div style={styles.row}>
            <span style={styles.label}>
              {renderStatusDot(metrics.serverReachable === true)}
              Server API
            </span>
            <span style={styles.value}>
              <span style={{
                color: metrics.serverReachable === null
                  ? '#888'
                  : metrics.serverReachable
                    ? '#00ff41'
                    : '#ff3333'
              }}>
                {metrics.serverReachable === null
                  ? 'CHECKING...'
                  : metrics.serverReachable
                    ? 'REACHABLE'
                    : 'UNREACHABLE'}
              </span>
            </span>
          </div>

          {/* Actions */}
          <div style={{ marginTop: '12px', borderTop: '1px solid #222', paddingTop: '12px' }}>
            <div style={styles.sectionTitle}>ACTIONS</div>
            <button
              style={Object.assign({}, styles.button, !gcAvailable ? { opacity: 0.4, cursor: 'not-allowed' } : {})}
              onClick={handleForceGC}
              disabled={!gcAvailable}
              title={gcAvailable ? 'Force garbage collection' : 'gc() not available (run Chrome with --js-flags="--expose-gc")'}
            >
              {gcAvailable ? 'Force GC' : 'Force GC (N/A)'}
            </button>
            <button
              style={Object.assign({}, styles.button, clearingCache ? { opacity: 0.4 } : {})}
              onClick={handleClearCache}
              disabled={clearingCache}
            >
              {clearingCache ? 'Clearing...' : 'Clear Cache'}
            </button>
            <button
              style={styles.button}
              onClick={function () { window.location.reload(); }}
            >
              Reload Page
            </button>
          </div>
        </div>

        {/* Template Test Links */}
        <div style={styles.section}>
          <div style={styles.sectionTitle}>TEMPLATE TEST LINKS</div>
          {TEMPLATES.map(function (tpl) {
            var href = '/apps/' + tpl.slug + '/test-instance';
            return (
              <a
                key={tpl.slug}
                href={href}
                style={styles.templateLink}
              >
                {tpl.label}
                <span style={{ color: '#666', marginLeft: '8px', fontSize: '10px' }}>
                  {href}
                </span>
              </a>
            );
          })}
        </div>

        {/* Memory Timeline (full width) */}
        <div style={Object.assign({}, styles.section, styles.fullWidth)}>
          <div style={styles.sectionTitle}>
            MEMORY TIMELINE
            <span style={{ color: '#666', fontSize: '11px', fontWeight: 'normal', marginLeft: '8px' }}>
              (sampled every 5s, last 60 samples = 5 min)
            </span>
          </div>
          {renderMemoryTimeline()}
        </div>

        {/* Environment Config (full width) */}
        <div style={Object.assign({}, styles.section, styles.fullWidth)}>
          <div style={styles.sectionTitle}>ENVIRONMENT</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px 16px' }}>
            {(function () {
              var envConfig: Record<string, string> = {};
              try {
                var c = config();
                envConfig = {
                  'API URL': c.apiUrl,
                  'WS URL': c.wsUrl,
                  'MQTT URL': c.mqttUrl,
                  'Device ID': c.deviceId,
                  'Idle Timeout': c.idleTimeout + ' ms',
                  'Heartbeat Interval': c.heartbeatInterval + ' ms',
                  'Reconnect Max Delay': c.reconnectMaxDelay + ' ms',
                };
              } catch (_e) {
                envConfig = { Error: 'Could not load config' };
              }

              var keys = Object.keys(envConfig);
              return keys.map(function (key) {
                return (
                  <div key={key} style={styles.row}>
                    <span style={styles.label}>{key}</span>
                    <span style={styles.value}>{envConfig[key]}</span>
                  </div>
                );
              });
            })()}
          </div>
        </div>
      </div>
    </div>
  );
}
