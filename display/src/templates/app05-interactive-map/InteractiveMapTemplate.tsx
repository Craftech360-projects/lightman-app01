import { useCallback } from 'react';
import { useAppShell } from '@/components/core/AppShell';
import { InteractiveMap } from '@/components/interactive/InteractiveMap';
import { IdleScreen } from '@/components/core/IdleScreen';
import { useIdleTimer } from '@/hooks/useIdleTimer';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { config } from '@/lib/config';
import type { NavMapConfig } from '@/lib/types';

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
  var navConfig = props.config;

  var idle = useIdleTimer({
    enabled: true,
    inactivityTimeout: navConfig.inactivityTimeout,
  });

  useHeartbeat({
    deviceId: config().deviceId,
    templateType: 'nav-map',
    instanceId: props.instanceId,
  });

  var handleInteraction = useCallback(
    function () {
      idle.resetInactivityTimer();
    },
    [idle.resetInactivityTimer]
  );

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <InteractiveMap
        mapImageUrl={navConfig.mapImageUrl}
        hotspots={navConfig.hotspots}
        onInteraction={handleInteraction}
      />
      {navConfig.idle && (
        <IdleScreen isIdle={idle.isIdle} idle={navConfig.idle} />
      )}
    </div>
  );
}

export { InteractiveMapTemplate };
export type { InteractiveMapTemplateProps };
