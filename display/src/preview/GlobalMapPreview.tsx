import React from 'react';
import { Custom10GlobalMapTemplate } from '@/templates/custom/custom10-wipro-global-map';

// ==========================================
// GlobalMapPreview — LOCAL REVIEW ONLY
// Renders custom10-wipro-global-map with no server/device needed.
// Open at: http://localhost:3403/display/preview?preview=global-map
// (Temporary harness — safe to delete once integrated.)
// ==========================================

export function GlobalMapPreview() {
  return React.createElement(
    'div',
    { style: { position: 'fixed', inset: 0, overflow: 'hidden', background: '#fff' } },
    React.createElement(Custom10GlobalMapTemplate, {
      config: {},
      instanceId: 'preview-instance',
    }),
  );
}
