import React, { useState, useEffect, useCallback, useRef, createContext, useContext } from 'react';
import type { AnyAppConfig, WSEvent, WSConfigUpdated } from '@/lib/types';
import type { ConnectionState } from '@/lib/ws';
import { config } from '@/lib/config';
import { getDeviceConfig } from '@/lib/api';
import { useFullscreen } from '@/hooks/useFullscreen';
import { useLogger } from '@/hooks/useLogger';
import { useWebSocket } from '@/hooks/useWebSocket';
import { useWatchdog } from '@/hooks/useWatchdog';
import { LoadingScreen } from './LoadingScreen';
import { ErrorScreen } from './ErrorScreen';

// ==========================================
// Types
// ==========================================

interface AppShellProps {
  children: (config: AnyAppConfig, templateType: string, instanceId: string) => React.ReactNode;
}

interface AppShellContextValue {
  instanceId: string;
  templateType: string;
  config: AnyAppConfig | null;
  isIdle: boolean;
  connectionState: ConnectionState;
  send: (event: string, payload: unknown) => void;
}

interface ErrorBoundaryProps {
  children: React.ReactNode;
  onError?: (error: Error) => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  retryCount: number;
  errorCount: number;
  lastErrorTime: number;
  countdown: number;
}

// ==========================================
// Context
// ==========================================

var AppShellContext = createContext<AppShellContextValue | null>(null);

function useAppShell(): AppShellContextValue {
  var ctx = useContext(AppShellContext);
  if (!ctx) {
    throw new Error('useAppShell must be used within AppShell');
  }
  return ctx;
}

// ==========================================
// Error Boundary (Class Component)
// ==========================================

var MAX_ERROR_RETRIES = 3;
var ERROR_RETRY_DELAY = 10; // seconds
var RAPID_ERROR_THRESHOLD = 3;
var RAPID_ERROR_WINDOW_MS = 60000;

class AppErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  private retryTimer: ReturnType<typeof setTimeout> | null;
  private countdownTimer: ReturnType<typeof setInterval> | null;

  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      retryCount: 0,
      errorCount: 0,
      lastErrorTime: 0,
      countdown: 0,
    };
    this.retryTimer = null;
    this.countdownTimer = null;
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      error: error,
    };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    console.error('[ErrorBoundary] Caught error:', error, errorInfo);

    if (this.props.onError) {
      this.props.onError(error);
    }

    var now = Date.now();
    var timeSinceLastError = now - this.state.lastErrorTime;
    var newErrorCount = this.state.errorCount;

    if (timeSinceLastError < RAPID_ERROR_WINDOW_MS) {
      newErrorCount = newErrorCount + 1;
    } else {
      newErrorCount = 1;
    }

    var self = this;
    this.setState({
      errorCount: newErrorCount,
      lastErrorTime: now,
    }, function () {
      if (newErrorCount >= RAPID_ERROR_THRESHOLD) {
        console.warn('[ErrorBoundary] Rapid errors detected (' + newErrorCount + ' in ' + RAPID_ERROR_WINDOW_MS + 'ms), reloading page');
        try {
          window.location.reload();
        } catch (_e) {
          // Fall through to normal retry
        }
        return;
      }

      if (self.state.retryCount < MAX_ERROR_RETRIES) {
        self.scheduleRetry();
      }
    });
  }

  componentWillUnmount(): void {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.countdownTimer !== null) {
      clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
  }

  scheduleRetry = (): void => {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
    }
    if (this.countdownTimer !== null) {
      clearInterval(this.countdownTimer);
    }

    this.setState({ countdown: ERROR_RETRY_DELAY });

    var self = this;
    this.countdownTimer = setInterval(function () {
      self.setState(function (prev: ErrorBoundaryState) {
        var next = prev.countdown - 1;
        if (next <= 0) {
          if (self.countdownTimer !== null) {
            clearInterval(self.countdownTimer);
            self.countdownTimer = null;
          }
          return { countdown: 0 };
        }
        return { countdown: next };
      });
    }, 1000);

    this.retryTimer = setTimeout(function () {
      self.retryTimer = null;
      if (self.countdownTimer !== null) {
        clearInterval(self.countdownTimer);
        self.countdownTimer = null;
      }
      self.handleRetry();
    }, ERROR_RETRY_DELAY * 1000);
  };

  handleRetry = (): void => {
    this.setState(function (prev: ErrorBoundaryState) {
      return {
        hasError: false,
        error: null,
        retryCount: prev.retryCount + 1,
        countdown: 0,
      };
    });
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      var errorMessage = this.state.error
        ? this.state.error.message
        : 'An unexpected error occurred';

      var isPermanent = this.state.retryCount >= MAX_ERROR_RETRIES;
      var deviceId = '';
      try {
        deviceId = config().deviceId;
      } catch (_e) {
        deviceId = 'unknown';
      }

      var detailParts: string[] = [];
      detailParts.push(errorMessage);
      if (deviceId) {
        detailParts.push('Device: ' + deviceId);
      }
      detailParts.push('Retry ' + (this.state.retryCount + 1) + '/' + MAX_ERROR_RETRIES);
      var detailMessage = detailParts.join('\n');

      if (isPermanent) {
        return React.createElement(ErrorScreen, {
          message: 'A persistent error has occurred. Please contact support.\n\n' + errorMessage + '\n\nDevice: ' + deviceId,
          onRetry: this.handleRetry,
        });
      }

      return React.createElement(ErrorScreen, {
        message: detailMessage,
        retryIn: this.state.countdown > 0 ? this.state.countdown : ERROR_RETRY_DELAY,
        onRetry: this.handleRetry,
      });
    }

    return this.props.children;
  }
}

// ==========================================
// AppShellInner (Functional Component)
// ==========================================

var CONFIG_FETCH_MAX_RETRIES = 3;
var CONFIG_FETCH_RETRY_DELAY = 5000;

function AppShellInner(props: AppShellProps) {
  var children = props.children;
  var cfg = config();

  // ---- State ----
  var appConfigTuple = useState<AnyAppConfig | null>(null);
  var appConfig = appConfigTuple[0];
  var setAppConfig = appConfigTuple[1];

  var templateTypeTuple = useState('');
  var templateType = templateTypeTuple[0];
  var setTemplateType = templateTypeTuple[1];

  var instanceIdTuple = useState('');
  var instanceId = instanceIdTuple[0];
  var setInstanceId = instanceIdTuple[1];

  var isLoadingTuple = useState(true);
  var isLoading = isLoadingTuple[0];
  var setIsLoading = isLoadingTuple[1];

  var loadErrorTuple = useState<string | null>(null);
  var loadError = loadErrorTuple[0];
  var setLoadError = loadErrorTuple[1];

  var isIdleTuple = useState(false);
  var isIdle = isIdleTuple[0];
  var setIsIdle = isIdleTuple[1];

  var orientationTuple = useState<'landscape' | 'portrait'>('landscape');
  var orientation = orientationTuple[0];
  var setOrientation = orientationTuple[1];

  var mountedRef = useRef(true);
  var fetchRetryCountRef = useRef(0);
  var fetchRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ---- Hooks ----
  useFullscreen({ enabled: true });

  var log = useLogger({
    deviceId: cfg.deviceId,
    templateType: templateType || 'unknown',
  });

  var ws = useWebSocket({
    deviceId: cfg.deviceId,
    instanceId: instanceId || 'pending',
    templateType: templateType || 'unknown',
    enabled: Boolean(cfg.deviceId),
  });

  useWatchdog({ enabled: true });

  // ---- Config Fetch ----

  var fetchConfig = useCallback(function () {
    if (!cfg.deviceId) {
      setLoadError('No device credentials found');
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setLoadError(null);

    getDeviceConfig(cfg.deviceId).then(
      function (deviceConfig) {
        if (!mountedRef.current) return;

        var assignedApp = deviceConfig.assignedApp;
        if (!assignedApp) {
          setLoadError('No app assigned to this device');
          setIsLoading(false);
          log.warn('No app assigned to device', { deviceId: cfg.deviceId });
          return;
        }

        // Override screenIndex from URL query param if present (multi-screen kiosk)
        var finalConfig = assignedApp.config;
        try {
          var urlParams = new URLSearchParams(window.location.search);
          var screenIndexParam = urlParams.get('screenIndex');
          if (screenIndexParam !== null) {
            var parsedScreenIndex = parseInt(screenIndexParam, 10);
            if (!Number.isNaN(parsedScreenIndex) && parsedScreenIndex >= 0) {
              finalConfig = Object.assign({}, finalConfig, { screenIndex: parsedScreenIndex });
            }
          }
        } catch (_e) {
          // ignore URL parsing errors
        }

        // Read device orientation
        if (deviceConfig.device?.orientation === 'portrait') {
          setOrientation('portrait');
        } else {
          setOrientation('landscape');
        }

        setAppConfig(finalConfig);
        setTemplateType(assignedApp.templateType);
        setInstanceId(assignedApp.instanceId);
        setIsLoading(false);
        setLoadError(null);
        fetchRetryCountRef.current = 0;
        log.info('Config loaded successfully', {
          instanceId: assignedApp.instanceId,
          templateType: assignedApp.templateType,
        });
      },
      function (error) {
        if (!mountedRef.current) return;

        var errorMsg = error instanceof Error ? error.message : String(error);
        log.error('Failed to fetch config', { error: errorMsg });

        if (fetchRetryCountRef.current < CONFIG_FETCH_MAX_RETRIES) {
          fetchRetryCountRef.current = fetchRetryCountRef.current + 1;
          log.info('Retrying config fetch', {
            attempt: fetchRetryCountRef.current,
            maxRetries: CONFIG_FETCH_MAX_RETRIES,
          });

          fetchRetryTimerRef.current = setTimeout(function () {
            fetchRetryTimerRef.current = null;
            if (mountedRef.current) {
              fetchConfig();
            }
          }, CONFIG_FETCH_RETRY_DELAY);
        } else {
          setLoadError('Failed to load configuration: ' + errorMsg);
          setIsLoading(false);
        }
      }
    );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg.deviceId]);

  // ---- Mount: fetch config ----

  useEffect(function () {
    mountedRef.current = true;
    fetchConfig();

    return function () {
      mountedRef.current = false;
      if (fetchRetryTimerRef.current !== null) {
        clearTimeout(fetchRetryTimerRef.current);
        fetchRetryTimerRef.current = null;
      }
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchConfig]);

  // ---- WebSocket Command Handlers ----

  useEffect(function () {
    function handleReload() {
      log.info('Received reload command');
      window.location.reload();
    }

    function handleNavigate() {
      // In SPA mode, navigate = re-fetch config (no URL changes)
      log.info('Received navigate command, re-fetching config');
      fetchRetryCountRef.current = 0;
      fetchConfig();
    }

    function handleRestart() {
      log.info('Received restart command');
      fetchRetryCountRef.current = 0;
      setAppConfig(null);
      setTemplateType('');
      setInstanceId('');
      setIsLoading(true);
      setLoadError(null);
      setIsIdle(false);
      fetchConfig();
    }

    function handleIdle() {
      log.info('Received idle command');
      setIsIdle(true);
    }

    function handleActivate() {
      log.info('Received activate command');
      setIsIdle(false);
    }

    function handleConfigUpdated(event: WSEvent) {
      var payload = event.payload as WSConfigUpdated;
      if (payload && payload.config) {
        var rawConfig = payload.config as unknown as Record<string, unknown>;
        var nextTemplateType = typeof rawConfig.templateType === 'string'
          ? rawConfig.templateType
          : '';
        var nextInstanceId = typeof rawConfig.instanceId === 'string'
          ? rawConfig.instanceId
          : '';

        log.info('Received config update', {
          templateType: nextTemplateType || templateType || 'unchanged',
          instanceId: nextInstanceId || instanceId || 'unchanged',
        });

        setAppConfig(payload.config);
        if (nextTemplateType) {
          setTemplateType(nextTemplateType);
        }
        if (nextInstanceId) {
          setInstanceId(nextInstanceId);
        }
      }
    }

    ws.onEvent('command:reload', handleReload);
    ws.onEvent('command:navigate', handleNavigate);
    ws.onEvent('command:restart', handleRestart);
    ws.onEvent('command:idle', handleIdle);
    ws.onEvent('command:activate', handleActivate);
    ws.onEvent('config:updated', handleConfigUpdated);

    return function () {
      ws.offEvent('command:reload', handleReload);
      ws.offEvent('command:navigate', handleNavigate);
      ws.offEvent('command:restart', handleRestart);
      ws.offEvent('command:idle', handleIdle);
      ws.offEvent('command:activate', handleActivate);
      ws.offEvent('config:updated', handleConfigUpdated);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchConfig]);

  // ---- Loading state ----

  if (isLoading) {
    return React.createElement(LoadingScreen, {
      message: 'Loading configuration...',
    });
  }

  // ---- Error state ----

  if (loadError) {
    return React.createElement(ErrorScreen, {
      message: loadError,
      retryIn: 10,
      onRetry: function () {
        fetchRetryCountRef.current = 0;
        fetchConfig();
      },
    });
  }

  // ---- Render children ----

  if (!appConfig || !templateType || !instanceId) {
    return React.createElement(LoadingScreen, {
      message: 'Waiting for app assignment...',
    });
  }

  var contextValue: AppShellContextValue = {
    instanceId: instanceId,
    templateType: templateType,
    config: appConfig,
    isIdle: isIdle,
    connectionState: ws.connectionState,
    send: ws.send,
  };

  var isPortrait = orientation === 'portrait';

  // For portrait: the physical screen is landscape (e.g. 1024x768) but monitor is rotated.
  // We rotate the container -90deg and swap dimensions so content renders portrait.
  // We set CSS vars --app-width/--app-height so child components use the correct dimensions
  // instead of 100vw/100vh which still refer to the unrotated viewport.
  var shellStyle: React.CSSProperties = isPortrait
    ? ({
        position: 'fixed',
        top: 0,
        left: 0,
        width: '100vh',
        height: '100vw',
        overflow: 'hidden',
        backgroundColor: '#000',
        transform: 'rotate(-90deg) translateX(-100vh)',
        transformOrigin: 'top left',
        '--app-width': '100vh',
        '--app-height': '100vw',
      } as React.CSSProperties)
    : ({
        position: 'fixed',
        top: 0,
        left: 0,
        width: '100vw',
        height: '100vh',
        overflow: 'hidden',
        backgroundColor: '#000',
        '--app-width': '100vw',
        '--app-height': '100vh',
      } as React.CSSProperties);

  return React.createElement(
    AppShellContext.Provider,
    { value: contextValue },
    React.createElement(
      'div',
      { style: shellStyle, 'data-appshell': 'true', 'data-idle': isIdle ? 'true' : 'false' },
      children(appConfig, templateType, instanceId)
    )
  );
}

// ==========================================
// Main AppShell Export
// ==========================================

function AppShell(props: AppShellProps) {
  return React.createElement(
    AppErrorBoundary,
    null,
    React.createElement(AppShellInner, props)
  );
}

// ==========================================
// Exports
// ==========================================

export { AppShell, AppShellContext, useAppShell };
export type { AppShellProps, AppShellContextValue };
