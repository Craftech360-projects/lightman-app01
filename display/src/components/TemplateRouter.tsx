import React, { useEffect, useState } from 'react';
import type { AnyAppConfig } from '@/lib/types';
import { TEMPLATE_REGISTRY, resolveTemplateType } from '@/templates/registry';
import { ErrorScreen } from '@/components/core/ErrorScreen';
import { useInteractionTelemetry } from '@/hooks/useInteractionTelemetry';
import { useHilightSessionActive } from '@/hooks/useHilightSessionActive';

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
  'custom13-art-explorer',
  'touch-scroll',
]);

/**
 * Templates that call useInteractionTelemetry() themselves, emitting rich
 * semantic events (carousel-swipe / a targeted tap).
 * These self-report, so the universal capture below stays OFF for them —
 * otherwise every meaningful action would be counted twice, once as its
 * semantic event and once as a generic 'tap'. Keep this in sync with the
 * `useInteractionTelemetry()` call sites under templates/.
 */
const SELF_INSTRUMENTED_TEMPLATE_TYPES = new Set<string>([
  'app03-touch-carousel',
]);

// ==========================================
// TemplateRouter
// ==========================================

function TemplateRouter(props: TemplateRouterProps) {
  const resolved = resolveTemplateType(props.templateType);
  const Component = TEMPLATE_REGISTRY[resolved];
  const track = useInteractionTelemetry();
  const [homeResetKey, setHomeResetKey] = useState(0);
  const remoteSessionActive = useHilightSessionActive();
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
    // An admin driving this screen over HiLight is a real user, but their input
    // arrives as synthetic events with gaps while they read. Letting the timer
    // run would remount the template back to home mid-diagnosis, under their
    // hands. The timer re-arms as soon as the session ends.
    if (remoteSessionActive) return;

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

    // Armed only by a real touch/interaction — not on mount. This timer forces
    // a full remount back to the template's home/attract state after 30s of no
    // touch, for when a visitor wanders off mid-browse. Starting it immediately
    // on mount fired it every 30s forever even when nobody ever touched the
    // screen, repeatedly wiping and restarting the untouched attract loop's
    // position (e.g. custom13's playlist would replay from item 1 every 30s,
    // never reaching items past the 30s mark).

    return () => {
      if (inactivityTimer) {
        clearTimeout(inactivityTimer);
      }
      interactionEvents.forEach((eventName) => {
        window.removeEventListener(eventName, startInactivityTimer);
      });
    };
  }, [isTouchHomeTemplate, props.instanceId, resolved, remoteSessionActive]);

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
