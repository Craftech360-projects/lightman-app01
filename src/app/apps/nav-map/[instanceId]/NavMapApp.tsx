'use client';

import { useCallback } from 'react';
import { AppShell, useAppShell } from '@/components/core/AppShell';
import { InteractiveMap } from '@/components/interactive/InteractiveMap';
import { IdleScreen } from '@/components/core/IdleScreen';
import { useIdleTimer } from '@/hooks/useIdleTimer';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { config } from '@/lib/config';
import type { NavMapConfig } from '@/lib/types';

function NavMapContent() {
  var appShell = useAppShell();
  var navConfig = appShell.config as NavMapConfig;

  var idle = useIdleTimer({
    enabled: true,
    inactivityTimeout: navConfig.inactivityTimeout,
  });

  var { setStatus } = useHeartbeat({
    deviceId: config().deviceId,
    templateType: 'nav-map',
    instanceId: appShell.instanceId,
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

interface NavMapAppProps {
  instanceId: string;
}

export function NavMapApp({ instanceId }: NavMapAppProps) {
  return (
    <AppShell instanceId={instanceId} templateType="nav-map">
      <NavMapContent />
    </AppShell>
  );
}
