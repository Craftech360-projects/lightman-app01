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

const AppShellContext = createContext<AppShellContextValue | null>(null);

function useAppShell(): AppShellContextValue {
  const ctx = useContext(AppShellContext);
  if (!ctx) {
    throw new Error('useAppShell must be used within AppShell');
  }
  return ctx;
}

// ==========================================
// Error Boundary (Class Component)
// ==========================================

const MAX_ERROR_RETRIES = 3;
const ERROR_RETRY_DELAY = 10; // seconds
const RAPID_ERROR_THRESHOLD = 3;
const RAPID_ERROR_WINDOW_MS = 60000;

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
      error,
    };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    console.error('[ErrorBoundary] Caught error:', error, errorInfo);

    this.props.onError?.(error);

    const now = Date.now();
    const timeSinceLastError = now - this.state.lastErrorTime;
    let newErrorCount = this.state.errorCount;

    if (timeSinceLastError < RAPID_ERROR_WINDOW_MS) {
      newErrorCount = newErrorCount + 1;
    } else {
      newErrorCount = 1;
    }

    this.setState({
      errorCount: newErrorCount,
      lastErrorTime: now,
    }, () => {
      if (newErrorCount >= RAPID_ERROR_THRESHOLD) {
        console.warn(`[ErrorBoundary] Rapid errors detected (${newErrorCount} in ${RAPID_ERROR_WINDOW_MS}ms), reloading page`);
        try {
          window.location.reload();
        } catch (_e) {
          // Fall through to normal retry
        }
        return;
      }

      if (this.state.retryCount < MAX_ERROR_RETRIES) {
        this.scheduleRetry();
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

    this.countdownTimer = setInterval(() => {
      this.setState((prev: ErrorBoundaryState) => {
        const next = prev.countdown - 1;
        if (next <= 0) {
          if (this.countdownTimer !== null) {
            clearInterval(this.countdownTimer);
            this.countdownTimer = null;
          }
          return { countdown: 0 };
        }
        return { countdown: next };
      });
    }, 1000);

    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.countdownTimer !== null) {
        clearInterval(this.countdownTimer);
        this.countdownTimer = null;
      }
      this.handleRetry();
    }, ERROR_RETRY_DELAY * 1000);
  };

  handleRetry = (): void => {
    this.setState((prev: ErrorBoundaryState) => ({
      hasError: false,
      error: null,
      retryCount: prev.retryCount + 1,
      countdown: 0,
    }));
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      const errorMessage = this.state.error?.message ?? 'An unexpected error occurred';

      const isPermanent = this.state.retryCount >= MAX_ERROR_RETRIES;
      let deviceId = '';
      try {
        deviceId = config().deviceId;
      } catch (_e) {
        deviceId = 'unknown';
      }

      const detailParts: string[] = [];
      detailParts.push(errorMessage);
      if (deviceId) {
        detailParts.push(`Device: ${deviceId}`);
      }
      detailParts.push(`Retry ${this.state.retryCount + 1}/${MAX_ERROR_RETRIES}`);
      const detailMessage = detailParts.join('\n');

      if (isPermanent) {
        return React.createElement(ErrorScreen, {
          message: `A persistent error has occurred. Please contact support.\n\n${errorMessage}\n\nDevice: ${deviceId}`,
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

const CONFIG_FETCH_MAX_RETRIES = 3;
const CONFIG_FETCH_RETRY_DELAY = 5000;

function AppShellInner(props: AppShellProps) {
  const children = props.children;
  const cfg = config();

  // ---- State ----
  const [appConfig, setAppConfig] = useState<AnyAppConfig | null>(null);
  const [templateType, setTemplateType] = useState('');
  const [instanceId, setInstanceId] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isIdle, setIsIdle] = useState(false);
  const [orientation, setOrientation] = useState<'landscape' | 'portrait'>('landscape');

  const mountedRef = useRef(true);
  const fetchRetryCountRef = useRef(0);
  const fetchRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [viewport, setViewport] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));

  // ---- Hooks ----
  useFullscreen({ enabled: true });

  const log = useLogger({
    deviceId: cfg.deviceId,
    templateType: templateType || 'unknown',
  });

  const ws = useWebSocket({
    deviceId: cfg.deviceId,
    instanceId: instanceId || 'pending',
    templateType: templateType || 'unknown',
    enabled: Boolean(cfg.deviceId),
  });

  useWatchdog({ enabled: true });

  // ---- Config Fetch ----

  const fetchConfig = useCallback(() => {
    if (!cfg.deviceId) {
      setLoadError('No device credentials found');
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setLoadError(null);

    getDeviceConfig(cfg.deviceId).then(
      (deviceConfig) => {
        if (!mountedRef.current) return;

        const assignedApp = deviceConfig.assignedApp;
        if (!assignedApp) {
          setLoadError('No app assigned to this device');
          setIsLoading(false);
          log.warn('No app assigned to device', { deviceId: cfg.deviceId });
          return;
        }

        // Override screenIndex from URL query param if present (multi-screen kiosk)
        let finalConfig = assignedApp.config;
        try {
          const urlParams = new URLSearchParams(window.location.search);
          const screenIndexParam = urlParams.get('screenIndex');
          if (screenIndexParam !== null) {
            const parsedScreenIndex = parseInt(screenIndexParam, 10);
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
      (error) => {
        if (!mountedRef.current) return;

        const errorMsg = error instanceof Error ? error.message : String(error);
        log.error('Failed to fetch config', { error: errorMsg });

        if (fetchRetryCountRef.current < CONFIG_FETCH_MAX_RETRIES) {
          fetchRetryCountRef.current = fetchRetryCountRef.current + 1;
          log.info('Retrying config fetch', {
            attempt: fetchRetryCountRef.current,
            maxRetries: CONFIG_FETCH_MAX_RETRIES,
          });

          fetchRetryTimerRef.current = setTimeout(() => {
            fetchRetryTimerRef.current = null;
            if (mountedRef.current) {
              fetchConfig();
            }
          }, CONFIG_FETCH_RETRY_DELAY);
        } else {
          setLoadError(`Failed to load configuration: ${errorMsg}`);
          setIsLoading(false);
        }
      }
    );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg.deviceId]);

  // ---- Mount: fetch config ----

  useEffect(() => {
    mountedRef.current = true;
    fetchConfig();

    return () => {
      mountedRef.current = false;
      if (fetchRetryTimerRef.current !== null) {
        clearTimeout(fetchRetryTimerRef.current);
        fetchRetryTimerRef.current = null;
      }
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchConfig]);

  useEffect(function () {
    var handleResize = function () {
      setViewport({
        width: window.innerWidth,
        height: window.innerHeight,
      });
    };

    window.addEventListener('resize', handleResize);
    return function () {
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  // ---- WebSocket Command Handlers ----

  useEffect(() => {
    const handleReload = () => {
      log.info('Received reload command');
      window.location.reload();
    };

    const handleNavigate = () => {
      // In SPA mode, navigate = re-fetch config (no URL changes)
      log.info('Received navigate command, re-fetching config');
      fetchRetryCountRef.current = 0;
      fetchConfig();
    };

    const handleRestart = () => {
      log.info('Received restart command');
      fetchRetryCountRef.current = 0;
      setAppConfig(null);
      setTemplateType('');
      setInstanceId('');
      setIsLoading(true);
      setLoadError(null);
      setIsIdle(false);
      fetchConfig();
    };

    const handleIdle = () => {
      log.info('Received idle command');
      setIsIdle(true);
    };

    const handleActivate = () => {
      log.info('Received activate command');
      setIsIdle(false);
    };

    const handleConfigUpdated = (event: WSEvent) => {
      const payload = event.payload as WSConfigUpdated;
      if (payload?.config) {
        const rawConfig = payload.config as unknown as Record<string, unknown>;
        const nextTemplateType = typeof rawConfig.templateType === 'string'
          ? rawConfig.templateType
          : '';
        const nextInstanceId = typeof rawConfig.instanceId === 'string'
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
    };

    ws.onEvent('command:reload', handleReload);
    ws.onEvent('command:navigate', handleNavigate);
    ws.onEvent('command:restart', handleRestart);
    ws.onEvent('command:idle', handleIdle);
    ws.onEvent('command:activate', handleActivate);
    ws.onEvent('config:updated', handleConfigUpdated);

    return () => {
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
      onRetry: () => {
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

  const contextValue: AppShellContextValue = {
    instanceId,
    templateType,
    config: appConfig,
    isIdle,
    connectionState: ws.connectionState,
    send: ws.send,
  };

  const isPortrait = orientation === 'portrait';
  const shouldEmulatePortrait = isPortrait && viewport.width >= viewport.height;

  // For portrait: the physical screen is landscape (e.g. 1024x768) but monitor is rotated.
  // We rotate the container -90deg and swap dimensions so content renders portrait.
  // We set CSS vars --app-width/--app-height so child components use the correct dimensions
  // instead of 100vw/100vh which still refer to the unrotated viewport.
  const shellStyle: React.CSSProperties = shouldEmulatePortrait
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
