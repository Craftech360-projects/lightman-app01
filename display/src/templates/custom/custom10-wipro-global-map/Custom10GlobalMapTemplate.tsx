import { useState, useCallback } from 'react';
import type { GlobalMapConfig } from './types';
import { GlobalMap } from './components/GlobalMap/GlobalMap';
import './styles/global.css';

interface Custom10GlobalMapTemplateProps {
  config: GlobalMapConfig;
  instanceId: string;
}

export function Custom10GlobalMapTemplate(_props: Custom10GlobalMapTemplateProps) {
  const [activeId, setActiveId] = useState<string | null>(
    new URLSearchParams(window.location.search).get('loc') || null,
  );

  const handleActivate = useCallback((id: string) => setActiveId(id), []);
  const handleRelease = useCallback(() => setActiveId(null), []);

  return (
    <div className="custom10-wipro-global-map">
      <GlobalMap
        activeId={activeId}
        onActivate={handleActivate}
        onRelease={handleRelease}
      />
    </div>
  );
}
