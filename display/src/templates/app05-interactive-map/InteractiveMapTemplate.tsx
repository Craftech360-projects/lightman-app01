import { useCallback } from 'react';
import { useAppShell } from '@/components/core/AppShell';
import { InteractiveMap } from '@/components/interactive/InteractiveMap';
import { IdleScreen } from '@/components/core/IdleScreen';
import { useIdleTimer } from '@/hooks/useIdleTimer';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { useInteractionTelemetry } from '@/hooks/useInteractionTelemetry';
import { config } from '@/lib/config';
import type { MapHotspot, NavMapConfig } from '@/lib/types';

// ==========================================
// Types
// ==========================================

interface InteractiveMapTemplateProps {
  config: NavMapConfig;
  instanceId: string;
}

// ==========================================
// InteractiveMapTemplate
// ==========================================

function InteractiveMapTemplate(props: InteractiveMapTemplateProps) {
  useAppShell();
  const navConfig = props.config;

  const idle = useIdleTimer({
    enabled: true,
    inactivityTimeout: navConfig.inactivityTimeout || 30000,
  });

  useHeartbeat({
    deviceId: config().deviceId,
    templateType: 'nav-map',
    instanceId: props.instanceId,
  });

  const track = useInteractionTelemetry();

  const handleInteraction = useCallback(
    () => {
      idle.resetInactivityTimer();
    },
    [idle.resetInactivityTimer]
  );

  // Only opening a point of interest is reported, not every pan/pinch — the
  // engagement question is which exhibits visitors looked up, not how much they
  // fidgeted with the map.
  const handleHotspotOpen = useCallback(
    (hotspot: MapHotspot) => {
      track('poi-open', { target: hotspot.id || hotspot.label });
    },
    [track]
  );

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <InteractiveMap
        mapImageUrl={navConfig.mapImageUrl}
        hotspots={navConfig.hotspots}
        onInteraction={handleInteraction}
        onHotspotOpen={handleHotspotOpen}
      />
      {navConfig.idle && (
        <IdleScreen isIdle={idle.isIdle} idle={navConfig.idle} />
      )}
    </div>
  );
}

export { InteractiveMapTemplate };
export type { InteractiveMapTemplateProps };
