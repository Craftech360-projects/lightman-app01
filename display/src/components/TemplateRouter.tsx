import React from 'react';
import type { AnyAppConfig, VideoLoopConfig, SlideshowConfig, MonophoneAudioConfig, ButtonAudioConfig, VideoSyncConfig, NavMapConfig, TouchScrollConfig, MediaExplorerConfig, ProximityConfig, MultiScreenConfig } from '@/lib/types';
import { VideoLoopTemplate } from '@/templates/VideoLoopTemplate';
import { SlideshowTemplate } from '@/templates/SlideshowTemplate';
import { MonophoneAudioTemplate } from '@/templates/MonophoneAudioTemplate';
import { ButtonAudioTemplate } from '@/templates/ButtonAudioTemplate';
import { VideoSyncTemplate } from '@/templates/VideoSyncTemplate';
import { NavMapTemplate } from '@/templates/NavMapTemplate';
import { TouchScrollTemplate } from '@/templates/TouchScrollTemplate';
import { MediaExplorerTemplate } from '@/templates/MediaExplorerTemplate';
import { ProximityTemplate } from '@/templates/ProximityTemplate';
import { MultiScreenTemplate } from '@/templates/MultiScreenTemplate';
import { ErrorScreen } from '@/components/core/ErrorScreen';

interface TemplateRouterProps {
  config: AnyAppConfig;
  templateType: string;
  instanceId: string;
}

function TemplateRouter(props: TemplateRouterProps) {
  var cfg = props.config;
  var templateType = props.templateType;
  var instanceId = props.instanceId;

  if (templateType === 'video-loop') {
    return React.createElement(VideoLoopTemplate, {
      config: cfg as VideoLoopConfig,
      instanceId: instanceId,
    });
  }

  if (templateType === 'slideshow') {
    return React.createElement(SlideshowTemplate, {
      config: cfg as SlideshowConfig,
      instanceId: instanceId,
    });
  }

  if (templateType === 'monophone-audio') {
    return React.createElement(MonophoneAudioTemplate, {
      config: cfg as MonophoneAudioConfig,
      instanceId: instanceId,
    });
  }

  if (templateType === 'button-audio') {
    return React.createElement(ButtonAudioTemplate, {
      config: cfg as ButtonAudioConfig,
      instanceId: instanceId,
    });
  }

  if (templateType === 'video-sync') {
    return React.createElement(VideoSyncTemplate, {
      config: cfg as VideoSyncConfig,
      instanceId: instanceId,
    });
  }

  if (templateType === 'nav-map') {
    return React.createElement(NavMapTemplate, {
      config: cfg as NavMapConfig,
      instanceId: instanceId,
    });
  }

  if (templateType === 'touch-scroll') {
    return React.createElement(TouchScrollTemplate, {
      config: cfg as TouchScrollConfig,
      instanceId: instanceId,
    });
  }

  if (templateType === 'media-explorer') {
    return React.createElement(MediaExplorerTemplate, {
      config: cfg as MediaExplorerConfig,
      instanceId: instanceId,
    });
  }

  if (templateType === 'proximity') {
    return React.createElement(ProximityTemplate, {
      config: cfg as ProximityConfig,
      instanceId: instanceId,
    });
  }

  if (templateType === 'multi-screen') {
    return React.createElement(MultiScreenTemplate, {
      config: cfg as MultiScreenConfig,
      instanceId: instanceId,
    });
  }

  // Unknown template
  return React.createElement(ErrorScreen, {
    message: 'Unknown template type: ' + templateType,
  });
}

export { TemplateRouter };
export type { TemplateRouterProps };
