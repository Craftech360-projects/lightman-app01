import React from 'react';
import { ComputersTemplate } from '@/templates/custom/custom11-computers';
import type { ComputersConfig } from '@/templates/custom/custom11-computers';

// ==========================================
// ComputersPreview — LOCAL REVIEW ONLY
// Renders custom11-computers with no server/device needed.
// Open at: http://localhost:3403/display/preview?preview=computers
// Add &debugHotspots=1 to see all plus-icon hit areas.
// (Temporary harness — safe to delete once integrated.)
//
// Names/categories/sections are hardcoded (data/computers.ts). Here we only
// supply sample uploaded media for a few computers, keyed by computer id then
// by the fixed section label.
// ==========================================

// Simple colored placeholder images as data URIs (no server needed).
function placeholder(label: string, bg: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="520">`
    + `<rect width="800" height="520" fill="${bg}"/>`
    + `<text x="400" y="270" font-family="sans-serif" font-size="40" fill="#fff" text-anchor="middle">${label}</text>`
    + `</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const SAMPLE_CONTENT: NonNullable<ComputersConfig['content']> = {
  // Series-86 (marker #1)
  c0: {
    images: {
      Photograph: [
        // NOTE: TIFF previews are rendered by the server (server/src/services/previewCache.ts),
        // so a real .tif sample can't be demoed in this "no server needed" harness — use a
        // placeholder here; TIFF support is exercised via real content when a server is running.
        { url: placeholder('Photo 1', '#2a5d3c'), caption: 'Series 86 in the field' },
      ],
      Brochure: [
        { url: placeholder('Brochure page 1', '#1d224f'), caption: 'Wipro series 86 Brochure' },
        { url: placeholder('Brochure page 2', '#32396f'), caption: 'Wipro series 86 Brochure — inside spread' },
      ],
    },
  },
  // Wipro Banker (marker #2)
  c1: {
    images: {
      Brochure: [{ url: placeholder('Wipro Banker', '#1d3a4f'), caption: 'Dedicated to branch accounting' }],
    },
  },
  // Genius 386 (marker #9)
  c8: {
    images: {
      Pamphlet: [{ url: placeholder('Genius 386 pamphlet', '#3a1d4f'), caption: '32-bit desktop pamphlet' }],
      Photograph: [{ url: placeholder('News', '#4f1d2a'), caption: 'Press coverage, 1987' }],
    },
  },
};

// Let the URL override numeric/boolean config here, so behaviour that only
// shows up after a timeout (bubble close, zone merge) can be exercised without
// waiting out the production defaults.
function numParam(name: string): number | undefined {
  const v = Number(new URLSearchParams(window.location.search).get(name));
  return Number.isFinite(v) && v > 0 ? v : undefined;
}

export function ComputersPreview() {
  const q = new URLSearchParams(window.location.search);
  const cfg: ComputersConfig = {
    speed: numParam('speed') ?? 60,
    direction: 'left',
    backgroundColor: '#606AA5',
    content: SAMPLE_CONTENT,
  };
  if (q.get('multiUser') === '1') cfg.multiUser = true;
  const bt = numParam('bubbleTimeoutSec');
  if (bt !== undefined) cfg.bubbleTimeoutSec = bt;
  const im = numParam('idleMergeSec');
  if (im !== undefined) cfg.idleMergeSec = im;

  return React.createElement(
    'div',
    { style: { position: 'fixed', inset: 0, overflow: 'hidden', background: '#606AA5' } },
    React.createElement(ComputersTemplate, {
      config: cfg,
      instanceId: 'preview-instance',
    }),
  );
}
