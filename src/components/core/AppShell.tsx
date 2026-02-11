'use client';

import React, { useState, useEffect, useCallback, useRef, createContext, useContext } from 'react';
import type { AnyAppConfig, WSEvent, WSConfigUpdated, WSNavigate } from '@/lib/types';
import type { ConnectionState } from '@/lib/ws';
import { config } from '@/lib/config';
import { getDeviceConfig } from '@/lib/api';
import { useFullscreen } from '@/hooks/useFullscreen';
import { useLogger } from '@/hooks/useLogger';
import { useWebSocket } from '@/hooks/useWebSocket';
import { LoadingScreen } from './LoadingScreen';
import { ErrorScreen } from './ErrorScreen';

// ==========================================
// Types
// ==========================================

interface AppShellProps {
  instanceId: string;
  templateType: string;
  enableIdle?: boolean;
  children: React.ReactNode | ((config: AnyAppConfig) => React.ReactNode);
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

class AppErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  private retryTimer: ReturnType<typeof setTimeout> | null;

  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      retryCount: 0,
    };
    this.retryTimer = null;
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      error: error,
    };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    console.error('[AppShell] Error boundary caught:', error, errorInfo);

    if (this.props.onError) {
      this.props.onError(error);
    }

    // Schedule auto-retry if under the limit
    if (this.state.retryCount < MAX_ERROR_RETRIES) {
      this.scheduleRetry();
    }
  }

  componentWillUnmount(): void {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  scheduleRetry = (): void => {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
    }

    var self = this;
    this.retryTimer = setTimeout(function () {
      self.retryTimer = null;
      self.handleRetry();
    }, ERROR_RETRY_DELAY * 1000);
  };

  handleRetry = (): void => {
    this.setState(function (prev: ErrorBoundaryState) {
      return {
        hasError: false,
        error: null,
        retryCount: prev.retryCount + 1,
      };
    });
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      var errorMessage = this.state.error
        ? this.state.error.message
        : 'An unexpected error occurred';

      var isPermanent = this.state.retryCount >= MAX_ERROR_RETRIES;

      if (isPermanent) {
        return React.createElement(ErrorScreen, {
          message: 'A persistent error has occurred. Please contact support.\n\n' + errorMessage,
          onRetry: this.handleRetry,
        });
      }

      return React.createElement(ErrorScreen, {
        message: errorMessage,
        retryIn: ERROR_RETRY_DELAY,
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
var CONFIG_FETCH_RETRY_DELAY = 5000; // 5s between retries

function AppShellInner(props: AppShellProps) {
  var instanceId = props.instanceId;
  var templateType = props.templateType;
  var enableIdle = props.enableIdle !== undefined ? props.enableIdle : false;
  var children = props.children;

  var cfg = config();

  // ---- State ----
  var appConfigTuple = useState<AnyAppConfig | null>(null);
  var appConfig = appConfigTuple[0];
  var setAppConfig = appConfigTuple[1];

  var isLoadingTuple = useState(true);
  var isLoading = isLoadingTuple[0];
  var setIsLoading = isLoadingTuple[1];

  var loadErrorTuple = useState<string | null>(null);
  var loadError = loadErrorTuple[0];
  var setLoadError = loadErrorTuple[1];

  var isIdleTuple = useState(false);
  var isIdle = isIdleTuple[0];
  var setIsIdle = isIdleTuple[1];

  var mountedRef = useRef(true);
  var fetchRetryCountRef = useRef(0);

  // ---- Hooks ----
  useFullscreen({ enabled: true });

  var log = useLogger({
    deviceId: cfg.deviceId,
    templateType: templateType,
    instanceId: instanceId,
  });

  var ws = useWebSocket({
    deviceId: cfg.deviceId,
    instanceId: instanceId,
    templateType: templateType,
    enabled: true,
  });

  // ---- Config Fetch ----

  var fetchConfig = useCallback(function () {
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

        if (assignedApp.instanceId !== instanceId) {
          setLoadError(
            'Config mismatch: expected instance ' + instanceId +
            ', got ' + assignedApp.instanceId
          );
          setIsLoading(false);
          log.warn('Instance ID mismatch', {
            expected: instanceId,
            received: assignedApp.instanceId,
          });
          return;
        }

        setAppConfig(assignedApp.config);
        setIsLoading(false);
        setLoadError(null);
        fetchRetryCountRef.current = 0;
        log.info('Config loaded successfully', { instanceId: instanceId });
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

          setTimeout(function () {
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
  }, [cfg.deviceId, instanceId]);

  // ---- Mount: fetch config ----

  useEffect(function () {
    mountedRef.current = true;
    fetchConfig();

    return function () {
      mountedRef.current = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchConfig]);

  // ---- WebSocket Command Handlers ----

  useEffect(function () {
    function handleReload() {
      log.info('Received reload command');
      window.location.reload();
    }

    function handleNavigate(event: WSEvent) {
      var payload = event.payload as WSNavigate;
      if (payload && payload.url) {
        log.info('Received navigate command', { url: payload.url });
        window.location.href = payload.url;
      }
    }

    function handleRestart() {
      log.info('Received restart command');
      fetchRetryCountRef.current = 0;
      setAppConfig(null);
      setIsLoading(true);
      setLoadError(null);
      setIsIdle(false);
      fetchConfig();
    }

    function handleIdle() {
      if (enableIdle) {
        log.info('Received idle command');
        setIsIdle(true);
      }
    }

    function handleActivate() {
      if (enableIdle) {
        log.info('Received activate command');
        setIsIdle(false);
      }
    }

    function handleConfigUpdated(event: WSEvent) {
      var payload = event.payload as WSConfigUpdated;
      if (payload && payload.config) {
        log.info('Received config update', { templateType: payload.config.templateType });
        setAppConfig(payload.config);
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
  }, [enableIdle, fetchConfig]);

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

  var renderedChildren: React.ReactNode;
  if (typeof children === 'function' && appConfig) {
    renderedChildren = (children as (config: AnyAppConfig) => React.ReactNode)(appConfig);
  } else {
    renderedChildren = children as React.ReactNode;
  }

  var contextValue: AppShellContextValue = {
    instanceId: instanceId,
    templateType: templateType,
    config: appConfig,
    isIdle: isIdle,
    connectionState: ws.connectionState,
    send: ws.send,
  };

  var shellStyle: React.CSSProperties = {
    position: 'fixed',
    top: 0,
    left: 0,
    width: '100vw',
    height: '100vh',
    overflow: 'hidden',
    backgroundColor: '#000',
  };

  return React.createElement(
    AppShellContext.Provider,
    { value: contextValue },
    React.createElement(
      'div',
      { style: shellStyle, 'data-appshell': 'true', 'data-idle': isIdle ? 'true' : 'false' },
      renderedChildren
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
