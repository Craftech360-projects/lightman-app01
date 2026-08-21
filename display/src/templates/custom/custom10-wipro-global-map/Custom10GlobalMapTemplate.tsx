import { useState, useCallback } from 'react';
import type { GlobalMapConfig } from './types';
import { PortraitMap } from './components/PortraitMap/PortraitMap';
import { PortraitFrame } from './components/PortraitFrame/PortraitFrame';
import { PhotoSlot } from './components/PhotoSlot/PhotoSlot';
import './styles/global.css';

interface Custom10GlobalMapTemplateProps {
  config: GlobalMapConfig;
  instanceId: string;
}

export function Custom10GlobalMapTemplate(props: Custom10GlobalMapTemplateProps) {
  const cfg = props.config ?? {};

  const [activeId, setActiveId] = useState<string | null>(
    new URLSearchParams(window.location.search).get('loc') || null,
  );

  const handleActivate = useCallback((id: string) => setActiveId(id), []);
  const handleRelease = useCallback(() => setActiveId(null), []);

  return (
    <div className="custom10-wipro-global-map">
      <PortraitFrame photo={<PhotoSlot config={cfg} instanceId={props.instanceId} />}>
        <PortraitMap
          activeId={activeId}
          onActivate={handleActivate}
          onRelease={handleRelease}
        />
      </PortraitFrame>
    </div>
  );
}
