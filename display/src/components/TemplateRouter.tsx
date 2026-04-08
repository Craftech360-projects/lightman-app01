import React from 'react';
import type { AnyAppConfig } from '@/lib/types';
import { TEMPLATE_REGISTRY, resolveTemplateType } from '@/templates/registry';
import { ErrorScreen } from '@/components/core/ErrorScreen';

// ==========================================
// Types
// ==========================================

interface TemplateRouterProps {
  config: AnyAppConfig;
  templateType: string;
  instanceId: string;
}

// ==========================================
// TemplateRouter
// ==========================================

function TemplateRouter(props: TemplateRouterProps) {
  const resolved = resolveTemplateType(props.templateType);
  const Component = TEMPLATE_REGISTRY[resolved];

  if (!Component) {
    return React.createElement(ErrorScreen, {
      message: `Unknown template type: ${props.templateType}`,
    });
  }

  return React.createElement(Component, {
    config: props.config,
    instanceId: props.instanceId,
  });
}

export { TemplateRouter };
export type { TemplateRouterProps };
