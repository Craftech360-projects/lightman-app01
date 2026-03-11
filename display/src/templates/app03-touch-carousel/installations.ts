/**
 * APP 03 — Touch Carousel Gallery
 * ~18 installations across multiple zones
 *
 * Auto-playing slideshow with dissolve transitions. Touch reveals bottom
 * carousel strip (iOS Photos-style). Swipe thumbnails to jump. Auto-hides
 * after inactivity.
 */

export interface InstallationDef {
  avCode: string;
  name: string;
  zone: string;
  screen: string;
  notes?: string;
}

export const INSTALLATIONS: InstallationDef[] = [
  { avCode: 'C-AV01', name: 'MHHP Role in National Building', zone: 'Prologue', screen: 'Projector 1920x1200', notes: 'Timed animated scroll with transparent background.' },
  { avCode: 'C-AV02', name: 'MHHP Role in National Building', zone: 'Prologue', screen: '13" touch', notes: 'Photos + videos mix.' },
  { avCode: 'C-AV03', name: 'Dr. Gulbanoo Premji', zone: 'Prologue', screen: '13" touch' },
  { avCode: 'D-AV02', name: 'Digitized Artefacts/Speeches', zone: 'Ambition', screen: '13" touch', notes: 'Continuous scroll of speech document. 30s inactivity dissolve to first frame.' },
  { avCode: 'D-AV06', name: 'Bamboo Quotes', zone: 'Ambition', screen: '13" touch', notes: 'Scrollable quotes for quotes not on physical bamboos.' },
  { avCode: 'F-AV03', name: 'PS PAI Images', zone: 'Consumer Care', screen: '13" touch', notes: '10-15s dissolve photo slideshow with carousel on touch.' },
  { avCode: 'F-AV14', name: 'LD Waxson Images', zone: 'Consumer Care', screen: '13" touch' },
  { avCode: 'F-AV18A', name: 'Nirapara Photos/Videos', zone: 'Consumer Care', screen: '13" touch' },
  { avCode: 'F-AV20', name: 'Lighting Product Images/Brochures/Videos', zone: 'Consumer Care', screen: '13" touch' },
  { avCode: 'F-AV21', name: 'Furniture Product Images/Brochures/Videos', zone: 'Consumer Care', screen: '13" touch' },
  { avCode: 'F-AV23', name: 'Product Images/Brochures/Videos', zone: 'Consumer Care', screen: '13" touch' },
  { avCode: 'G-AV12a', name: 'Infrastructure/Manufacturing Facilities Videos', zone: 'WIN', screen: '55" 4K touch', notes: 'Buttons or touchscreen — panel under rework.' },
  { avCode: 'H-AV10a', name: 'GE Interactive Artbook', zone: 'IT Post 2000', screen: '24" touch', notes: 'Interactive animated artbook with web-like touch exploration.' },
  { avCode: 'H-AV10c', name: 'Nortel Interactive Artbook', zone: 'IT Post 2000', screen: '24" touch', notes: 'Interactive animated artbook.' },
  { avCode: 'H-AV11', name: 'Tandem and Sun Microsystems', zone: 'IT Post 2000', screen: '24" touch x 2', notes: 'Interactive animated artbook.' },
  { avCode: 'H-AV12d', name: 'Intel Interactive Artbook', zone: 'IT Post 2000', screen: '24" touch', notes: 'Interactive animated artbook.' },
  { avCode: 'H-AV17', name: 'Bill Gates', zone: 'IT Pre 2000', screen: '24"', notes: 'Could be sensor-triggered: still frame -> sensor -> fade -> video -> still.' },
  { avCode: 'H-AV23', name: 'IP Patents and Growth', zone: 'IT Post 2000', screen: '24"', notes: 'Looped video with infographics — 12 keyframe animation.' },
];
