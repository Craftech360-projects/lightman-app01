import type { GlobalLocation } from '../types';

// ==========================================
// Wipro global presence — location dataset
// ==========================================
// Coordinates are in the Map.svg viewBox space (0 0 702.24 362.77).
//  - `marker` = the PIN GLYPH centre measured from Map.svg (getBBox of the
//    teardrop path). Touch must land on the pin and a small surround only —
//    never on the labels — so these must stay pixel-exact.
//  - `callout` = top-left of the detail card, taken from the matching text block
//    in `Map complete.svg` (complete-space coord + clip offset 112.21, 37.59).
// `categories` are derived from the entity names (Infrastructure Engineering →
// hydraulic, PARI/Ferretto/Mailhot → industrial automation, Givon → aerospace,
// Water division → water, Electronic Materials → additive). Verify with client.

export const locations: readonly GlobalLocation[] = [
  {
    id: 'usa',
    label: 'USA',
    marker: { x: 150.49, y: 139.54 },
    categories: ['aerospace', 'industrial-automation'],
    companies: [
      'Wipro Givon Holdings Inc.',
      'Wipro Givon USA Inc.',
      'Wipro Pari Inc.',
      'Wipro Enterprises Inc.',
      'Wipro Pari Robotics Inc.',
      'Ferreto Group INC',
      'Mailhot Industries Holdings USA Inc., Delaware',
      'Mailhot Industries USA, Inc. (New Hampshire)',
      'Jarp Industries, Inc., (Wisconsin)',
    ],
    callout: { x: 180.0, y: 138.3, anchor: 'right' },
  },
  {
    id: 'canada',
    label: 'CANADA',
    marker: { x: 124.4, y: 115.97 },
    categories: ['industrial-automation'],
    companies: [
      'Wipro Pari Robotics Canada Inc.',
      '9515-2534 Québec Inc.',
      '9513-5471 Quebec Inc',
      'Placement Groupe MI Inc.',
      'Industries Mailhot Inc.',
    ],
    callout: { x: 164.1, y: 81.3, anchor: 'top' },
  },
  {
    id: 'mexico',
    label: 'MEXICO',
    marker: { x: 132.12, y: 192.42 },
    categories: ['industrial-automation'],
    companies: [
      'Wipro PARI Mexico',
      'MII Canada Holding, S.A. de C.V.',
      'Mailhot de Mexico, S. de R.L. De C.V.',
    ],
    callout: { x: 153.2, y: 213.3, anchor: 'bottom' },
  },
  {
    id: 'brazil',
    label: 'BRAZIL',
    marker: { x: 223.69, y: 250.07 },
    categories: ['hydraulic-cylinder'],
    companies: [
      'Wipro Enterprises Participações Ltda',
      'Wipro Do Brasil Industrial Ltda',
    ],
    callout: { x: 251.1, y: 236.8, anchor: 'right' },
  },
  {
    id: 'sweden',
    label: 'SWEDEN',
    marker: { x: 352.57, y: 71.73 },
    categories: ['hydraulic-cylinder'],
    companies: ['Wipro Infrastructure Engineering AB'],
    callout: { x: 298.5, y: 58.0, anchor: 'left' },
  },
  {
    id: 'finland',
    label: 'FINLAND',
    marker: { x: 366.43, y: 83.91 },
    categories: ['hydraulic-cylinder'],
    companies: ['Wipro Infrastructure Engineering Oy.'],
    callout: { x: 393.8, y: 70.7, anchor: 'right' },
  },
  {
    id: 'germany',
    label: 'GERMANY',
    marker: { x: 330.88, y: 118.31 },
    categories: ['industrial-automation'],
    companies: ['Wipro PARI Gmbh', 'Wipro Hochrainer Gmbh'],
    callout: { x: 280.2, y: 128.7, anchor: 'left' },
  },
  {
    id: 'romania',
    label: 'ROMANIA',
    marker: { x: 367.27, y: 112.33 },
    categories: ['industrial-automation', 'hydraulic-cylinder'],
    companies: [
      'Wipro PARI Romania S.R.L.',
      'Wipro Infrastructure Engineering S.A.',
    ],
    callout: { x: 397.4, y: 125.0, anchor: 'right' },
  },
  {
    id: 'italy',
    label: 'ITALY',
    marker: { x: 335.41, y: 135.11 },
    categories: ['industrial-automation'],
    companies: ['Wipro Pari Italy SRL', 'Wipro Ferretto SRL'],
    callout: { x: 278.6, y: 167.3, anchor: 'bottom' },
  },
  {
    id: 'israel',
    label: 'ISRAEL',
    marker: { x: 384.09, y: 168.61 },
    categories: ['aerospace'],
    companies: [
      'Wipro Givon Limited',
      'I4 Valley - Karmiel',
      'Incubator for Smart Industry Ltd',
    ],
    callout: { x: 336.6, y: 162.1, anchor: 'left' },
  },
  {
    id: 'maharashtra',
    label: 'MAHARASHTRA',
    marker: { x: 465.31, y: 198.18 },
    categories: ['wipro-water'],
    companies: [
      'Wipro Enterprises Private Limited - Office for Wipro Water division',
    ],
    callout: { x: 411.4, y: 190.8, anchor: 'left' },
  },
  {
    id: 'jaipur',
    label: 'JAIPUR',
    marker: { x: 463.17, y: 179.86 },
    categories: ['additive-manufacturing', 'industrial-automation'],
    companies: [
      'Wipro Global Engineering and Electronic Materials Private Limited',
      'Wipro Pari Private Limited - Factory',
    ],
    callout: { x: 483.3, y: 172.5, anchor: 'right' },
  },
  {
    id: 'bengaluru',
    label: 'BENGALURU',
    marker: { x: 469.96, y: 210.89 },
    categories: [],
    companies: ['Wipro Enterprises Private Limited'],
    callout: { x: 422.0, y: 237.8, anchor: 'bottom' },
  },
  {
    id: 'chennai',
    label: 'CHENNAI',
    marker: { x: 474.56, y: 215.5 },
    categories: [],
    companies: ['Wipro Enterprises Private Limited'],
    callout: { x: 494.4, y: 199.4, anchor: 'right' },
  },
  {
    id: 'hindupur',
    label: 'HINDUPUR',
    marker: { x: 474.01, y: 206.28 },
    categories: ['additive-manufacturing'],
    companies: [
      'Wipro Global Engineering and Electronic Materials Private Limited',
    ],
    callout: { x: 405.1, y: 221.7, anchor: 'bottom' },
  },
];
