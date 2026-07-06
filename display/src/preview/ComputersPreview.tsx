import React from 'react';
import { ComputersTemplate } from '@/templates/custom/custom11-computers';
import type { ComputerHotspot } from '@/templates/custom/custom11-computers';

// ==========================================
// ComputersPreview — LOCAL REVIEW ONLY
// Renders custom11-computers with no server/device needed.
// Open at: http://localhost:3403/display/preview?preview=computers
// Add &debugHotspots=1 to see all plus-icon hit areas.
// (Temporary harness — safe to delete once integrated.)
// ==========================================

// Simple colored placeholder images as data URIs (no server needed).
function placeholder(label: string, bg: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="520">`
    + `<rect width="800" height="520" fill="${bg}"/>`
    + `<text x="400" y="270" font-family="sans-serif" font-size="40" fill="#fff" text-anchor="middle">${label}</text>`
    + `</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const SAMPLE_HOTSPOTS: ComputerHotspot[] = [
  {
    index: 0,
    title: 'WIPRO SERIES 86',
    sections: [
      {
        id: 's0',
        label: 'TIFF test',
        items: [
          // Base-aware so it resolves under the dev server's /display/ base.
          { url: `${import.meta.env.BASE_URL}computers-tiff-sample.tif`, caption: 'Sample .tif — decoded client-side with UTIF' },
        ],
      },
      {
        id: 's1',
        label: 'Brochure',
        items: [
          { url: placeholder('Brochure page 1', '#1d224f'), caption: 'Wipro series 86 Brochure' },
          { url: placeholder('Brochure page 2', '#32396f'), caption: 'Wipro series 86 Brochure — inside spread' },
        ],
      },
      {
        id: 's2',
        label: 'Advertisements',
        items: [
          { url: placeholder('Advertisement', '#5d2a52'), caption: 'Print advertisement, 1981' },
        ],
      },
      {
        id: 's3',
        label: 'Images',
        items: [
          { url: placeholder('Photo 1', '#2a5d3c'), caption: 'Series 86 in the field' },
          { url: placeholder('Photo 2', '#2a4b5d'), caption: 'Assembly line' },
          { url: placeholder('Photo 3', '#5d4b2a'), caption: 'Launch event' },
        ],
      },
      {
        id: 's4',
        label: 'In the news',
        items: [
          { url: placeholder('Newspaper clipping', '#444'), caption: 'Times of India, 1981' },
        ],
      },
    ],
  },
  {
    index: 1,
    title: 'WIPRO BANKER',
    sections: [
      {
        id: 's1',
        label: 'Images',
        items: [{ url: placeholder('Wipro Banker', '#1d3a4f'), caption: 'Dedicated to branch accounting' }],
      },
    ],
  },
  {
    index: 8,
    title: 'WIPRO S 386',
    sections: [
      {
        id: 's1',
        label: 'Brochure',
        items: [{ url: placeholder('S 386 Brochure', '#3a1d4f'), caption: "World's first 32-bit minicomputer brochure" }],
      },
      {
        id: 's2',
        label: 'In the news',
        items: [{ url: placeholder('News', '#4f1d2a'), caption: 'Press coverage, 1987' }],
      },
    ],
  },
];

export function ComputersPreview() {
  return React.createElement(
    'div',
    { style: { position: 'fixed', inset: 0, overflow: 'hidden', background: '#606AA5' } },
    React.createElement(ComputersTemplate, {
      config: {
        speed: 60,
        direction: 'left',
        backgroundColor: '#606AA5',
        hotspots: SAMPLE_HOTSPOTS,
      },
      instanceId: 'preview-instance',
    }),
  );
}
