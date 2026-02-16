'use client';

import { useEffect, useState, useCallback } from 'react';
import type { WSEvent } from '@/lib/types';
import { wsManager, type ConnectionState } from '@/lib/ws';

interface UseWebSocketOptions {
  deviceId: string;
  instanceId: string;
  templateType: string;
  enabled?: boolean;
}

interface UseWebSocketReturn {
  connectionState: ConnectionState;
  isConnected: boolean;
  send: (event: string, payload: unknown) => void;
  onEvent: (eventType: string, callback: (event: WSEvent) => void) => void;
  offEvent: (eventType: string, callback: (event: WSEvent) => void) => void;
}

export function useWebSocket(options: UseWebSocketOptions): UseWebSocketReturn {
  var enabled = options.enabled !== undefined ? options.enabled : true;
  var deviceId = options.deviceId;
  var instanceId = options.instanceId;
  var templateType = options.templateType;

  var connectionStateTuple = useState<ConnectionState>('disconnected');
  var connectionState = connectionStateTuple[0];
  var setConnectionState = connectionStateTuple[1];

  useEffect(function () {
    if (!enabled) return;

    wsManager.connect(deviceId, instanceId, templateType);

    var handleStateChange = function (state: ConnectionState) {
      setConnectionState(state);
    };
    wsManager.onStateChange(handleStateChange);

    return function () {
      wsManager.offStateChange(handleStateChange);
      wsManager.disconnect();
    };
  }, [deviceId, instanceId, templateType, enabled]);

  var send = useCallback(function (event: string, payload: unknown) {
    wsManager.send(event, payload);
  }, []);

  var onEvent = useCallback(function (eventType: string, callback: (event: WSEvent) => void) {
    wsManager.on(eventType, callback);
  }, []);

  var offEvent = useCallback(function (eventType: string, callback: (event: WSEvent) => void) {
    wsManager.off(eventType, callback);
  }, []);

  return {
    connectionState: connectionState,
    isConnected: connectionState === 'connected',
    send: send,
    onEvent: onEvent,
    offEvent: offEvent,
  };
}
