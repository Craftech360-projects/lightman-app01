// ==========================================
// custom11-computers — HARDCODED computer catalogue
//
// Names, categories, and material-type sections are FIXED (source: the museum's
// "Chronicles of Innovation — 40 digital items" list). Admins no longer type
// these; they only upload images/captions per section (see the admin panel).
//
// `defaultMarker` maps each computer to a "+" marker on the banner (index into
// data/hotspots.ts). A computer shown in more than one place maps to several
// markers (an array, e.g. [13, 18]). There are 39 computers and 39 markers;
// a couple of computers are currently unassigned (-1). The mapping can be
// overridden per-device from the admin panel (config.content[id].marker).
//
// NOTE: keep this list in sync with the admin copy in
// admin/src/components/template-configs/Custom11ComputersConfig.tsx
// ==========================================

export interface StaticComputer {
  /** stable id (never reused) — used as the key for admin-uploaded content */
  id: string;
  /** computer name shown as the bubble title */
  name: string;
  /** category (drives the bubble colour); '' = uncategorised */
  category: string;
  /** material-type section labels, in order */
  sections: string[];
  /** default "+" marker index into data/hotspots.ts; an array places the same
   *  computer on several markers; -1 if unassigned */
  defaultMarker: number | number[];
}

export const UNCATEGORIZED = 'Uncategorized';

/** '' -> 'Uncategorized', for colour/badge lookups. */
export function categoryKey(category: string): string {
  return category.trim() ? category.trim() : UNCATEGORIZED;
}

// Ordered list of categories (first-appearance order), Uncategorized last.
export const CATEGORIES: string[] = [
  'Series 86',
  'Landmark',
  'Genius',
  'Synergy',
  'Super Genius',
  'Green PC',
  'Laptop',
  UNCATEGORIZED,
];

// Default bubble colour per category (drawn from the artwork palette). Admins
// can override any of these from the "Category Colors" panel.
export const DEFAULT_CATEGORY_COLORS: Record<string, string> = {
  'Series 86': '#EFEB68',
  Landmark: '#EA9F6C',
  Genius: '#8FC964',
  Synergy: '#B897C6',
  'Super Genius': '#72BCE9',
  'Green PC': '#5DC1B7',
  Laptop: '#FFD756',
  [UNCATEGORIZED]: '#F8F293',
};

export const COMPUTERS: StaticComputer[] = [
  { id: 'c0',  name: 'Series-86',                 category: 'Series 86',    sections: ['Photograph', 'Brochure'],                                         defaultMarker: 0 },
  { id: 'c1',  name: 'Wipro Banker',              category: 'Series 86',    sections: ['Brochure', 'News Clippings'],                                     defaultMarker: 1 },
  { id: 'c2',  name: 'Wipro Z-650',              category: '',              sections: ['Brochure', 'Article', 'Photograph'],                              defaultMarker: 2 },
  { id: 'c3',  name: 'Wipro PC-XT',              category: '',              sections: ['Brochure', 'Article'],                                            defaultMarker: 4 },
  { id: 'c4',  name: 'Wipro Series 86-E',        category: 'Series 86',    sections: ['Article'],                                                        defaultMarker: 3 },
  { id: 'c5',  name: 'Wipro Series 286',         category: 'Series 86',    sections: ['Articles'],                                                       defaultMarker: 5 },
  { id: 'c6',  name: 'Landmark II',              category: 'Landmark',     sections: ['Archival Material'],                                              defaultMarker: 6 },
  { id: 'c7',  name: 'Wipro PC Telex',           category: '',             sections: ['Brochure', 'Article'],                                            defaultMarker: 7 },
  { id: 'c8',  name: 'Genius 386',               category: 'Genius',       sections: ['Pamphlet', 'Photograph'],                                         defaultMarker: 8 },
  { id: 'c9',  name: 'Genius 486',               category: 'Genius',       sections: ['Brochure'],                                                       defaultMarker: 9 },
  { id: 'c10', name: 'SPARCstation 1',           category: '',             sections: ['Pamphlet', 'Photograph'],                                         defaultMarker: 10 },
  { id: 'c11', name: 'Landmark 4860',            category: 'Landmark',     sections: ['Newsclipping', 'Brochure', 'Advertisement', 'Photograph'],        defaultMarker: 11 },
  { id: 'c12', name: 'Wipro Synergy',            category: 'Synergy',      sections: ['Article', 'Photograph'],                                          defaultMarker: 12 },
  { id: 'c13', name: 'SPARCworkstation SLC',     category: '',             sections: ['Article'],                                                        defaultMarker: [13, 18] },
  { id: 'c14', name: 'Fusion 900',               category: '',             sections: ['Advertisement', 'Article'],                                       defaultMarker: 14 },
  { id: 'c15', name: 'Wipro Acer Power 6200',    category: '',             sections: ['Article'],                                                        defaultMarker: 15 },
  { id: 'c16', name: 'Wipro NetPower 48X',       category: '',             sections: ['Hardware', 'Manual'],                                             defaultMarker: 16 },
  { id: 'c17', name: 'Wipro Mentor',             category: '',             sections: ['Brochure', 'Advertisment'],                                       defaultMarker: 17 },
  { id: 'c18', name: 'Super Genius PC (Super Genius 6100 (Home Computer))', category: 'Super Genius', sections: ['Hardware', 'Newsclipping', 'Article', 'Pamphlet', 'Advertisement'], defaultMarker: 25 },
  { id: 'c19', name: 'Wipro Little Genius- (LittleGenius 4000E)', category: 'Genius', sections: ['Hardware'],                                            defaultMarker: 19 },
  { id: 'c20', name: 'Wipro Acer Altos (900K)',  category: '',             sections: ['Hardware', 'Article'],                                            defaultMarker: 20 },
  { id: 'c21', name: 'Super Genius 7000B',       category: 'Super Genius', sections: ['Hardware', 'Advertisment', 'Newsclipping'],                       defaultMarker: 21 },
  { id: 'c22', name: 'Super genius 9000',        category: 'Super Genius', sections: ['Hardware', 'Advertisment', 'Newsclipping'],                       defaultMarker: 22 },
  { id: 'c23', name: 'Wipro Little Genius (Wipro Little Genius Notebook & Charger (Isaac V George Fonds))', category: 'Genius', sections: ['Hardware', 'Newsclipping'], defaultMarker: 23 },
  { id: 'c24', name: 'Landmark E2',              category: 'Landmark',     sections: ['Hardware', 'Advertisement'],                                      defaultMarker: 24 },
  { id: 'c25', name: 'Super Genius- new look',   category: 'Super Genius', sections: ['Hardware', 'News in magazine'],                                   defaultMarker: [26, 38] },
  { id: 'c26', name: 'Evolv by Wipro',           category: 'Green PC',     sections: ['Hardware', 'Specification information web page'],                  defaultMarker: -1 },
  { id: 'c27', name: 'E.go (blue)',              category: 'Laptop',       sections: ['Hardware', 'Advertisement'],                                      defaultMarker: 27 },
  { id: 'c28', name: 'Wipro E.Go Wipro workbook, (Brown)', category: 'Green PC', sections: ['Hardware', 'Advertisement'],                               defaultMarker: 28 },
  { id: 'c29', name: 'Wipro Netpower 5210',      category: '',             sections: ['Newsclipping'],                                                   defaultMarker: 29 },
  { id: 'c30', name: 'Landmark 860 MS',          category: 'Landmark',     sections: ['Brochure', 'Photograph'],                                         defaultMarker: -1 },
  { id: 'c31', name: 'Wipro Supernova',          category: '',             sections: ['Articles'],                                                       defaultMarker: 30 },
  { id: 'c34', name: 'Wipro S-6820',             category: '',             sections: ['Photograph', 'Advertisement', 'Article'],                         defaultMarker: 31 },
  { id: 'c35', name: 'Wipro Voyager Home PC',    category: '',             sections: ['Article'],                                                        defaultMarker: 32 },
  { id: 'c36', name: 'PC/AT',                     category: '',             sections: ['Brochure', 'Pamphlet'],                                           defaultMarker: 33 },
  { id: 'c37', name: 'Super Genius Impact',      category: 'Green PC',     sections: ['Article', 'Newsclippings', 'Paphlet'],                            defaultMarker: 34 },
  { id: 'c38', name: 'Super Genius E',           category: 'Green PC',     sections: ['Article', 'Paphlet'],                                             defaultMarker: 35 },
  { id: 'c39', name: 'Wipro Netpower',           category: '',             sections: ['Hardware', 'Advertisement'],                                      defaultMarker: 36 },
  { id: 'c40', name: 'Wipro S-6830 V',           category: '',             sections: ['Pamphlet'],                                                       defaultMarker: 37 },
];
