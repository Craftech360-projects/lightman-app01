import type { ComponentType } from 'react';

// ==========================================
// Template Imports — Catalog Apps
// ==========================================

import { TouchCarouselTemplate } from './app03-touch-carousel';
import { MediaLoopTemplate } from './app04-media-loop';
import { QuoteScrollTemplate } from './app08-quote-scroll';

// ==========================================
// Template Imports — Shared / Utility
// ==========================================

import { TouchScrollTemplate } from './shared';

// ==========================================
// Template Imports — Custom
// ==========================================

import { MonophoneAudioTemplate } from './custom/app01-monophone-audio';
import { WiproTimelineTemplate } from './custom/custom01-wipro-timeline';
import { ReceptionProgramTemplate } from './custom/custom06-reception-program';
import { OscTriggerTemplate } from './custom/custom07-osc';
import { MuseumKioskTemplate } from './custom/custom08-museum-kiosk';
import { MultiTriggerTemplate } from './custom/custom09-multi-trigger';
import { Custom10GlobalMapTemplate } from './custom/custom10-wipro-global-map';
import { ComputersTemplate } from './custom/custom11-computers';
import { Custom12IpPortfolioTemplate } from './custom/custom12-ip-portfolio';
import { ArtExplorerTemplate } from './custom/custom13-art-explorer';

// ==========================================
// Template Imports — Unity / WebGL
// ==========================================

import { UnityWebglTemplate } from './unity-webgl';

// ==========================================
// Template Registry
// ==========================================

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const TEMPLATE_REGISTRY: Record<string, ComponentType<any>> = {
  // Catalog apps
  'app03-touch-carousel': TouchCarouselTemplate,
  'app04-media-loop': MediaLoopTemplate,
  'app08-quote-scroll': QuoteScrollTemplate,
  // Shared / utility
  'touch-scroll': TouchScrollTemplate,
  // Custom
  'app01-monophone-audio': MonophoneAudioTemplate,
  'custom01-wipro-timeline': WiproTimelineTemplate,
  'custom06-reception-program': ReceptionProgramTemplate,
  'custom07-osc': OscTriggerTemplate,
  'custom08-museum-kiosk': MuseumKioskTemplate,
  'custom09-multi-trigger': MultiTriggerTemplate,
  'custom10-wipro-global-map': Custom10GlobalMapTemplate,
  'custom11-computers': ComputersTemplate,
  'custom12-ip-portfolio': Custom12IpPortfolioTemplate,
  'custom13-art-explorer': ArtExplorerTemplate,
  // Unity / WebGL
  'unity-webgl': UnityWebglTemplate,
};

// ==========================================
// Aliases (empty — legacy names removed)
// ==========================================

export const TEMPLATE_ALIASES: Record<string, string> = {};

// ==========================================
// Resolver
// ==========================================

export function resolveTemplateType(type: string): string {
  return TEMPLATE_ALIASES[type] || type;
}
