'use client';

import { useEffect, useState, useRef } from 'react';
import { mqttManager } from '@/lib/mqtt';
import type { MqttEvent, MqttEventType } from '@/lib/types';

interface UseMqttOptions {
  controllerId: string;
  enabled?: boolean;
}

interface UseMqttResult {
  isConnected: boolean;
  lastEvent: MqttEvent | null;
}

export function useMqtt(options: UseMqttOptions): UseMqttResult {
  var controllerId = options.controllerId;
  var enabled = options.enabled !== undefined ? options.enabled : true;

  var [isConnected, setIsConnected] = useState(false);
  var [lastEvent, setLastEvent] = useState<MqttEvent | null>(null);
  var callbacksRef = useRef<Map<MqttEventType, Array<Function>>>(new Map());

  useEffect(
    function () {
      if (!enabled || !controllerId) return;

      mqttManager.connect();

      var stateHandler = function (connected: boolean) {
        setIsConnected(connected);
      };

      var eventHandler = function (event: MqttEvent) {
        setLastEvent(event);

        // Dispatch to registered type-specific callbacks
        var handlers = callbacksRef.current.get(event.type);
        if (handlers) {
          handlers.forEach(function (cb) {
            try {
              if (event.type === 'button:press' && event.buttonId !== undefined) {
                cb(event.buttonId);
              } else if (event.type === 'proximity:enter' && event.distance !== undefined) {
                cb(event.distance);
              } else {
                cb();
              }
            } catch (err) {
              console.error('[useMqtt] Callback error:', err);
            }
          });
        }
      };

      mqttManager.onStateChange(stateHandler);
      mqttManager.subscribe(controllerId, eventHandler);

      setIsConnected(mqttManager.isConnected());

      return function () {
        mqttManager.offStateChange(stateHandler);
        mqttManager.unsubscribe(controllerId, eventHandler);
        mqttManager.disconnect();
      };
    },
    [controllerId, enabled]
  );

  return { isConnected: isConnected, lastEvent: lastEvent };
}

// ==========================================
// Convenience hooks for specific hardware
// ==========================================

interface UseMonophoneOptions {
  controllerId: string;
  enabled?: boolean;
  debounceMs?: number;
}

interface UseMonophoneResult {
  isPickedUp: boolean;
  isConnected: boolean;
}

export function useMonophone(options: UseMonophoneOptions): UseMonophoneResult {
  var controllerId = options.controllerId;
  var enabled = options.enabled !== undefined ? options.enabled : true;
  var debounceMs = options.debounceMs || 200;

  var [isPickedUp, setIsPickedUp] = useState(false);
  var debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  var debounceRef = useRef(debounceMs);
  debounceRef.current = debounceMs;
  var mqtt = useMqtt({ controllerId: controllerId, enabled: enabled });

  var applyPickupStateRef = useRef(function (newState: boolean) {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(function () {
      setIsPickedUp(newState);
      debounceTimerRef.current = null;
    }, debounceRef.current);
  });

  // MQTT path
  useEffect(
    function () {
      if (!mqtt.lastEvent) return;
      var event = mqtt.lastEvent;
      if (event.type === 'monophone:pickup' || event.type === 'monophone:hangup') {
        applyPickupStateRef.current(event.type === 'monophone:pickup');
      }
      return function () {
        if (debounceTimerRef.current !== null) {
          clearTimeout(debounceTimerRef.current);
        }
      };
    },
    [mqtt.lastEvent]
  );

  // Local agent WebSocket path — direct from agent on this device (no server round-trip)
  useEffect(
    function () {
      if (!enabled) return;

      var ws: WebSocket | null = null;
      var closed = false;

      function connect() {
        try {
          ws = new WebSocket('ws://127.0.0.1:3402');
          ws.onmessage = function (e) {
            try {
              var msg = JSON.parse(e.data) as { type?: string; payload?: { type?: string; controllerId?: string } };
              if (msg.type !== 'hardware:event' || !msg.payload) return;
              if (controllerId && msg.payload.controllerId && msg.payload.controllerId !== controllerId) return;
              if (msg.payload.type === 'monophone:pickup') applyPickupStateRef.current(true);
              else if (msg.payload.type === 'monophone:hangup') applyPickupStateRef.current(false);
            } catch (_e) { /* ignore */ }
          };
          ws.onclose = function () {
            if (!closed) setTimeout(connect, 2000);
          };
        } catch (_e) { /* ignore */ }
      }

      connect();
      return function () {
        closed = true;
        ws?.close();
      };
    },
    [controllerId, enabled]
  );

  return { isPickedUp: isPickedUp, isConnected: mqtt.isConnected };
}

interface UseButtonPanelOptions {
  controllerId: string;
  enabled?: boolean;
}

interface UseButtonPanelResult {
  lastButtonId: number | null;
  lastPressTime: number;
  isConnected: boolean;
}

export function useButtonPanel(options: UseButtonPanelOptions): UseButtonPanelResult {
  var controllerId = options.controllerId;
  var enabled = options.enabled !== undefined ? options.enabled : true;

  var [lastButtonId, setLastButtonId] = useState<number | null>(null);
  var [lastPressTime, setLastPressTime] = useState(0);
  var mqtt = useMqtt({ controllerId: controllerId, enabled: enabled });

  useEffect(
    function () {
      if (!mqtt.lastEvent) return;

      var event = mqtt.lastEvent;

      if (event.type === 'button:press' && event.buttonId !== undefined) {
        setLastButtonId(event.buttonId);
        setLastPressTime(event.timestamp);
      }
    },
    [mqtt.lastEvent]
  );

  return {
    lastButtonId: lastButtonId,
    lastPressTime: lastPressTime,
    isConnected: mqtt.isConnected,
  };
}

interface UseProximityOptions {
  controllerId: string;
  enabled?: boolean;
  activationDistance?: number;
  deactivationDelay?: number;
}

interface UseProximityResult {
  isPresent: boolean;
  distance: number | null;
  isConnected: boolean;
}

export function useProximity(options: UseProximityOptions): UseProximityResult {
  var controllerId = options.controllerId;
  var enabled = options.enabled !== undefined ? options.enabled : true;
  var activationDistance = options.activationDistance || 100;
  var deactivationDelay = options.deactivationDelay || 3000;

  var [isPresent, setIsPresent] = useState(false);
  var [distance, setDistance] = useState<number | null>(null);
  var leaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  var mqtt = useMqtt({ controllerId: controllerId, enabled: enabled });

  useEffect(
    function () {
      if (!mqtt.lastEvent) return;

      var event = mqtt.lastEvent;

      if (event.type === 'proximity:enter') {
        var dist = event.distance !== undefined ? event.distance : 0;
        setDistance(dist);

        if (dist <= activationDistance) {
          if (leaveTimerRef.current !== null) {
            clearTimeout(leaveTimerRef.current);
            leaveTimerRef.current = null;
          }
          setIsPresent(true);
        }
      } else if (event.type === 'proximity:leave') {
        setDistance(null);

        if (leaveTimerRef.current !== null) {
          clearTimeout(leaveTimerRef.current);
        }

        leaveTimerRef.current = setTimeout(function () {
          setIsPresent(false);
          leaveTimerRef.current = null;
        }, deactivationDelay);
      }
    },
    [mqtt.lastEvent, activationDistance, deactivationDelay]
  );

  // Cleanup leave timer on unmount
  useEffect(function () {
    return function () {
      if (leaveTimerRef.current !== null) {
        clearTimeout(leaveTimerRef.current);
      }
    };
  }, []);

  return {
    isPresent: isPresent,
    distance: distance,
    isConnected: mqtt.isConnected,
  };
}
