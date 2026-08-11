import React, { useEffect, useState } from 'react';
import type { AnyAppConfig } from '@/lib/types';
import { TEMPLATE_REGISTRY, resolveTemplateType } from '@/templates/registry';
import { ErrorScreen } from '@/components/core/ErrorScreen';
import { useInteractionTelemetry } from '@/hooks/useInteractionTelemetry';

// ==========================================
// Types
// ==========================================

interface TemplateRouterProps {
  config: AnyAppConfig;
  templateType: string;
  instanceId: string;
  revision: string;
}

const TOUCH_HOME_TIMEOUT_MS = 30000;

const TOUCH_HOME_TEMPLATE_TYPES = new Set([
  'app03-touch-carousel',
  'app05-interactive-map',
  'app06-media-browser',
  'custom13-art-explorer',
  'touch-scroll',
]);

/**
 * Templates that call useInteractionTelemetry() themselves, emitting rich
 * semantic events (navigate / poi-open / carousel-swipe / a targeted tap).
 * These self-report, so the universal capture below stays OFF for them —
 * otherwise every meaningful action would be counted twice, once as its
 * semantic event and once as a generic 'tap'. Keep this in sync with the
 * `useInteractionTelemetry()` call sites under templates/.
 */
const SELF_INSTRUMENTED_TEMPLATE_TYPES = new Set<string>([
  'app03-touch-carousel',
  'app05-interactive-map',
  'app06-media-browser',
]);

// ==========================================
// TemplateRouter
// ==========================================

function TemplateRouter(props: TemplateRouterProps) {
  const resolved = resolveTemplateType(props.templateType);
  const Component = TEMPLATE_REGISTRY[resolved];
  const track = useInteractionTelemetry();
  const [homeResetKey, setHomeResetKey] = useState(0);
  const isTouchHomeTemplate = TOUCH_HOME_TEMPLATE_TYPES.has(resolved);
  const screenIndex = typeof (props.config as { screenIndex?: unknown }).screenIndex === 'number'
    ? String((props.config as { screenIndex?: number }).screenIndex)
    : 'na';

  useEffect(() => {
    setHomeResetKey(0);
  }, [props.instanceId, resolved]);

  // Universal interaction capture. Templates that don't self-report engagement
  // (media-loop, quote-scroll, the WebGL and data-driven ones) would otherwise
  // record zero visitor interactions — a plain screen touch went to no counter.
  // One passive, document-level pointerdown listener emits a coalesced 'tap' for
  // those templates so any touch/click anywhere is counted. It stays OFF for
  // self-instrumented templates, which emit richer semantic events already. The
  // 'tap' coalescing in useInteractionTelemetry bounds this to ~1 WS message per
  // second, so it never touches the animation hot path.
  useEffect(() => {
    if (SELF_INSTRUMENTED_TEMPLATE_TYPES.has(resolved)) return;

    const onPointerDown = () => {
      track('tap', { target: 'screen' });
    };
    // pointerdown unifies mouse, touch, and pen; capture-phase so it fires even
    // if a template stops propagation on its own handlers.
    window.addEventListener('pointerdown', onPointerDown, { passive: true, capture: true });

    return () => {
      window.removeEventListener('pointerdown', onPointerDown, {
        capture: true,
      } as EventListenerOptions);
    };
  }, [resolved, track, props.instanceId]);

  useEffect(() => {
    if (!isTouchHomeTemplate) return;

    let inactivityTimer: ReturnType<typeof setTimeout> | null = null;

    const startInactivityTimer = () => {
      if (inactivityTimer) {
        clearTimeout(inactivityTimer);
      }
      inactivityTimer = setTimeout(() => {
        inactivityTimer = null;
        setHomeResetKey((prev) => prev + 1);
      }, TOUCH_HOME_TIMEOUT_MS);
    };

    const interactionEvents = [
      'touchstart',
      'touchend',
      'pointerdown',
      'mousedown',
      'wheel',
      'keydown',
    ] as const;

    interactionEvents.forEach((eventName) => {
      window.addEventListener(eventName, startInactivityTimer);
    });

    startInactivityTimer();

    return () => {
      if (inactivityTimer) {
        clearTimeout(inactivityTimer);
      }
      interactionEvents.forEach((eventName) => {
        window.removeEventListener(eventName, startInactivityTimer);
      });
    };
  }, [isTouchHomeTemplate, props.instanceId, resolved]);

  if (!Component) {
    return React.createElement(ErrorScreen, {
      message: `Unknown template type: ${props.templateType}`,
    });
  }

  return React.createElement(Component, {
    key: `${props.instanceId}:${props.revision}:${screenIndex}:${homeResetKey}`,
    config: props.config,
    instanceId: props.instanceId,
  });
}

export { TemplateRouter };
export type { TemplateRouterProps };
