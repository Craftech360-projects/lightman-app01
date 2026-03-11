/**
 * APP 01 — Monophone Audio Player
 * ~26 installations across 12 zones
 *
 * Modes: single (one story per handset) or multi (button-selected stories)
 */

export interface InstallationDef {
  avCode: string;
  name: string;
  zone: string;
  mode: 'single' | 'multi';
  notes?: string;
}

export const INSTALLATIONS: InstallationDef[] = [
  { avCode: 'D-AV03', name: 'People Garden', zone: 'Ambition', mode: 'multi', notes: 'Welcome message invites user to press buttons, each plays a different audio file. 3-second mute gap between stories.' },
  { avCode: 'F-AV01', name: 'AHP Audio Clip — Sunflower Strategy', zone: 'Consumer Care', mode: 'single' },
  { avCode: 'F-AV04', name: '4 Anecdotes of Integrity', zone: 'Consumer Care', mode: 'single' },
  { avCode: 'F-AV09', name: '2 Audio Stories', zone: 'Consumer Care', mode: 'single', notes: 'Could be single or multi-button depending on UX decision.' },
  { avCode: 'F-AV16', name: 'Sumit Keshan / Founder Stories', zone: 'Consumer Care', mode: 'single' },
  { avCode: 'F-AV18', name: 'Anil Chugh on Food Business', zone: 'Consumer Care', mode: 'single' },
  { avCode: 'F-AV24', name: 'Audio Stories', zone: 'Consumer Care', mode: 'single', notes: 'UNCONFIRMED — present in master design but absent in AV brief.' },
  { avCode: 'F-AV25', name: 'Audio Stories', zone: 'Consumer Care', mode: 'single', notes: 'UNCONFIRMED — present in master design but absent in AV brief.' },
  { avCode: 'G-AV03', name: 'WIN Employees Voices', zone: 'WIN', mode: 'single', notes: 'Could be single or multi-button.' },
  { avCode: 'G-AV04', name: 'WIN Employees Voices', zone: 'WIN', mode: 'single', notes: 'Could be single or multi-button.' },
  { avCode: 'G-AV06', name: 'WIN Employees Voices', zone: 'WIN', mode: 'single' },
  { avCode: 'G-AV10', name: 'WIN Employees Voices', zone: 'WIN', mode: 'single', notes: 'Could be single or multi-button.' },
  { avCode: 'H-AV01', name: 'Audio Stories — People\'s Voice', zone: 'IT Pre 2000', mode: 'single', notes: 'Could be single or multi-button.' },
  { avCode: 'H-AV03', name: 'People\'s Voices', zone: 'IT Pre 2000', mode: 'single' },
  { avCode: 'H-AV06', name: 'Ram Agrawal on Wipro Peripherals', zone: 'IT Pre 2000', mode: 'single' },
  { avCode: 'H-AV07a', name: 'Girish Elchuri Story', zone: 'IT Pre 2000', mode: 'single' },
  { avCode: 'H-AV07c', name: 'Victor Jayakar Story', zone: 'IT Pre 2000', mode: 'single' },
  { avCode: 'H-AV08b', name: 'Prakash Mutalik Story', zone: 'IT Pre 2000', mode: 'single' },
  { avCode: 'H-AV09a', name: 'Hari Shetty Story', zone: 'IT Pre 2000', mode: 'single' },
  { avCode: 'H-AV09b', name: 'Revathi Kasturi Story', zone: 'IT Pre 2000', mode: 'single' },
  { avCode: 'H-AV09c', name: 'KR Sanjeev Story', zone: 'IT Pre 2000', mode: 'single' },
  { avCode: 'H-AV10b', name: 'Jack Welch Story', zone: 'IT Post 2000', mode: 'single' },
  { avCode: 'H-AV10d', name: 'Nagamani Murthy', zone: 'IT Post 2000', mode: 'single' },
  { avCode: 'H-AV12a', name: '4 Audio Stories', zone: 'IT Post 2000', mode: 'multi' },
  { avCode: 'H-AV12b', name: 'Audio Story', zone: 'IT Post 2000', mode: 'single' },
  { avCode: 'H-AV12c', name: 'Audio Stories X 2', zone: 'IT Post 2000', mode: 'single', notes: 'Could be multi-button.' },
  { avCode: 'H-AV13a', name: 'Audio Stories X 2', zone: 'IT Post 2000', mode: 'single' },
  { avCode: 'H-AV13c', name: 'Audio Stories X 2', zone: 'IT Post 2000', mode: 'single' },
  { avCode: 'J-AV01', name: 'PSN on Wipro Circles of Responsibility', zone: 'Azim Premji Foundation', mode: 'single' },
];
