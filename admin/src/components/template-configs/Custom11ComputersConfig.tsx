import { useCallback, useMemo, useRef, useState } from 'react';
import { Monitor, Plus, Trash2, Upload, Loader2, ChevronDown, ChevronRight, Search, AlertTriangle } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import {
  useFieldHelpers,
  useConfigData,
  SegmentedControl,
  LABEL_CLS,
  INPUT_CLS,
  ConfigSection,
  ConfigPageLayout,
  type ConfigPanelProps,
  type SectionDef,
} from './SharedConfigFields';

const USER_MODE_OPTIONS = [
  { value: 'single', label: 'Single User' },
  { value: 'multi', label: 'Multi User' },
];
import { SearchableContentMultiPicker } from '../SearchableContentPicker';
import { TiffImage, isTiffUrl } from '../TiffImage';
import { useAuthStore } from '../../stores/auth';

// ==========================================
// custom11-computers — Computers Banner config
//
// Computer names, categories and material-type sections are HARDCODED (mirror
// of display/src/templates/custom/custom11-computers/data/computers.ts). This
// panel only lets admins:
//   - upload images/captions into each computer's fixed sections
//   - pick which "+" marker a computer maps to (default is pre-assigned)
//   - choose a bubble colour per category
// Keep the COMPUTERS list below in sync with the display copy.
// ==========================================

const UNCATEGORIZED = 'Uncategorized';

const CATEGORIES: string[] = [
  'Series 86',
  'Landmark',
  'Genius',
  'Synergy',
  'Super Genius',
  'Green PC',
  'Laptop',
  UNCATEGORIZED,
];

const DEFAULT_CATEGORY_COLORS: Record<string, string> = {
  'Series 86': '#EFEB68',
  Landmark: '#EA9F6C',
  Genius: '#8FC964',
  Synergy: '#B897C6',
  'Super Genius': '#72BCE9',
  'Green PC': '#5DC1B7',
  Laptop: '#FFD756',
  [UNCATEGORIZED]: '#F8F293',
};

const categoryKey = (category: string) => (category.trim() ? category.trim() : UNCATEGORIZED);
const isPdfUrl = (url: string) => /\.pdf($|\?|#)/i.test(url);

// A computer's default marker may be a single index or several (same machine
// shown in more than one place). Normalise to an array of valid (>=0) indices.
const toMarkers = (v: number | number[] | undefined): number[] =>
  v === undefined ? [] : (Array.isArray(v) ? v : [v]).filter((n) => n >= 0);
const fmtMarkers = (nums: number[]): string => nums.map((n) => `#${n + 1}`).join(', ');

interface StaticComputer {
  id: string;
  name: string;
  category: string;
  sections: string[];
  defaultMarker: number | number[];
}

const COMPUTERS: StaticComputer[] = [
  { id: 'c0', name: 'Series-86', category: 'Series 86', sections: ['Photograph', 'Brochure'], defaultMarker: 0 },
  { id: 'c1', name: 'Wipro Banker', category: 'Series 86', sections: ['Brochure', 'News Clippings'], defaultMarker: 1 },
  { id: 'c2', name: 'Wipro Z-650', category: '', sections: ['Brochure', 'Article', 'Photograph'], defaultMarker: 2 },
  { id: 'c3', name: 'Wipro PC-XT', category: '', sections: ['Brochure', 'Article'], defaultMarker: 4 },
  { id: 'c4', name: 'Wipro Series 86-E', category: 'Series 86', sections: ['Article'], defaultMarker: 3 },
  { id: 'c5', name: 'Wipro Series 286', category: 'Series 86', sections: ['Articles'], defaultMarker: 5 },
  { id: 'c6', name: 'Landmark II', category: 'Landmark', sections: ['Archival Material'], defaultMarker: 6 },
  { id: 'c7', name: 'Wipro PC Telex', category: '', sections: ['Brochure', 'Article'], defaultMarker: 7 },
  { id: 'c8', name: 'Genius 386', category: 'Genius', sections: ['Pamphlet', 'Photograph'], defaultMarker: 8 },
  { id: 'c9', name: 'Genius 486', category: 'Genius', sections: ['Brochure'], defaultMarker: 9 },
  { id: 'c10', name: 'SPARCstation 1', category: '', sections: ['Pamphlet', 'Photograph'], defaultMarker: 10 },
  { id: 'c11', name: 'Landmark 4860', category: 'Landmark', sections: ['Newsclipping', 'Brochure', 'Advertisement', 'Photograph'], defaultMarker: 11 },
  { id: 'c12', name: 'Wipro Synergy', category: 'Synergy', sections: ['Article', 'Photograph'], defaultMarker: 12 },
  { id: 'c13', name: 'SPARCworkstation SLC', category: '', sections: ['Article'], defaultMarker: [13, 18] },
  { id: 'c14', name: 'Fusion 900', category: '', sections: ['Advertisement', 'Article'], defaultMarker: 14 },
  { id: 'c15', name: 'Wipro Acer Power 6200', category: '', sections: ['Article'], defaultMarker: 15 },
  { id: 'c16', name: 'Wipro NetPower 48X', category: '', sections: ['Hardware', 'Manual'], defaultMarker: 16 },
  { id: 'c17', name: 'Wipro Mentor', category: '', sections: ['Brochure', 'Advertisment'], defaultMarker: 17 },
  { id: 'c18', name: 'Super Genius PC (Super Genius 6100 (Home Computer))', category: 'Super Genius', sections: ['Hardware', 'Newsclipping', 'Article', 'Pamphlet', 'Advertisement'], defaultMarker: 25 },
  { id: 'c19', name: 'Wipro Little Genius- (LittleGenius 4000E)', category: 'Genius', sections: ['Hardware'], defaultMarker: 19 },
  { id: 'c20', name: 'Wipro Acer Altos (900K)', category: '', sections: ['Hardware', 'Article'], defaultMarker: 20 },
  { id: 'c21', name: 'Super Genius 7000B', category: 'Super Genius', sections: ['Hardware', 'Advertisment', 'Newsclipping'], defaultMarker: 21 },
  { id: 'c22', name: 'Super genius 9000', category: 'Super Genius', sections: ['Hardware', 'Advertisment', 'Newsclipping'], defaultMarker: 22 },
  { id: 'c23', name: 'Wipro Little Genius (Wipro Little Genius Notebook & Charger (Isaac V George Fonds))', category: 'Genius', sections: ['Hardware', 'Newsclipping'], defaultMarker: 23 },
  { id: 'c24', name: 'Landmark E2', category: 'Landmark', sections: ['Hardware', 'Advertisement'], defaultMarker: 24 },
  { id: 'c25', name: 'Super Genius- new look', category: 'Super Genius', sections: ['Hardware', 'News in magazine'], defaultMarker: [26, 38] },
  { id: 'c26', name: 'Evolv by Wipro', category: 'Green PC', sections: ['Hardware', 'Specification information web page'], defaultMarker: -1 },
  { id: 'c27', name: 'E.go (blue)', category: 'Laptop', sections: ['Hardware', 'Advertisement'], defaultMarker: 27 },
  { id: 'c28', name: 'Wipro E.Go Wipro workbook, (Brown)', category: 'Green PC', sections: ['Hardware', 'Advertisement'], defaultMarker: 28 },
  { id: 'c29', name: 'Wipro Netpower 5210', category: '', sections: ['Newsclipping'], defaultMarker: 29 },
  { id: 'c30', name: 'Landmark 860 MS', category: 'Landmark', sections: ['Brochure', 'Photograph'], defaultMarker: -1 },
  { id: 'c31', name: 'Wipro Supernova', category: '', sections: ['Articles'], defaultMarker: 30 },
  { id: 'c34', name: 'Wipro S-6820', category: '', sections: ['Photograph', 'Advertisement', 'Article'], defaultMarker: 31 },
  { id: 'c35', name: 'Wipro Voyager Home PC', category: '', sections: ['Article'], defaultMarker: 32 },
  { id: 'c36', name: 'PC/AT', category: '', sections: ['Brochure', 'Pamphlet'], defaultMarker: 33 },
  { id: 'c37', name: 'Super Genius Impact', category: 'Green PC', sections: ['Article', 'Newsclippings', 'Paphlet'], defaultMarker: 34 },
  { id: 'c38', name: 'Super Genius E', category: 'Green PC', sections: ['Article', 'Paphlet'], defaultMarker: 35 },
  { id: 'c39', name: 'Wipro Netpower', category: '', sections: ['Hardware', 'Advertisement'], defaultMarker: 36 },
  { id: 'c40', name: 'Wipro S-6830 V', category: '', sections: ['Pamphlet'], defaultMarker: 37 },
];

const MARKER_COUNT = 39;

const SECTIONS: SectionDef[] = [
  { id: 'scroll', title: 'Scroll', color: '#606AA5' },
  { id: 'multiuser', title: 'Two-Person Mode', color: '#0891b2' },
  { id: 'categories', title: 'Category Colors', color: '#8FC964' },
  { id: 'computers', title: 'Computers', color: '#d97706' },
  { id: 'display', title: 'Display', color: '#7c3aed' },
];

const DIRECTION_OPTIONS = [
  { value: 'left', label: 'Left' },
  { value: 'right', label: 'Right' },
];

interface HotspotItem {
  url: string;
  caption?: string;
  contentId?: string;
}

interface ComputerContent {
  marker?: number;
  images?: Record<string, HotspotItem[]>;
  /** Lutron signal number — used directly as the BACnet object instance for
   *  this artifact's light. Mirrors ComputerContent in
   *  display/src/templates/custom/custom11-computers/types.ts */
  signal?: number;
}

type ContentMap = Record<string, ComputerContent>;

interface PickTarget {
  computerId: string;
  section: string;
}

// ---------- Category colours ----------

function CategoryColorEditor({
  config,
  onChange,
}: {
  config: Record<string, unknown>;
  onChange: (config: Record<string, unknown>) => void;
}) {
  const colors = (config.categoryColors as Record<string, string> | undefined) || {};

  const setColor = (cat: string, value: string) => {
    onChange({ ...config, categoryColors: { ...colors, [cat]: value } });
  };
  const reset = (cat: string) => {
    const next = { ...colors };
    delete next[cat];
    onChange({ ...config, categoryColors: next });
  };

  return (
    <div className="space-y-2">
      {CATEGORIES.map((cat) => {
        const value = colors[cat] ?? DEFAULT_CATEGORY_COLORS[cat];
        const overridden = colors[cat] !== undefined && colors[cat] !== DEFAULT_CATEGORY_COLORS[cat];
        return (
          <div key={cat} className="flex items-center gap-3 px-3 py-2 rounded-xl bg-surface-50 border border-surface-100">
            <div className="h-6 w-6 rounded-lg border border-surface-200 shrink-0" style={{ background: value }} />
            <div className="flex-1 text-sm font-medium text-surface-800">{cat}</div>
            <input
              type="color"
              value={value}
              onChange={(e) => setColor(cat, e.target.value)}
              className="h-8 w-8 rounded-lg border border-surface-200 cursor-pointer p-0.5"
            />
            <input
              type="text"
              value={value}
              onChange={(e) => setColor(cat, e.target.value)}
              className={`${INPUT_CLS} max-w-[110px] font-mono`}
            />
            {overridden && (
              <button
                type="button"
                onClick={() => reset(cat)}
                className="text-xs font-medium text-surface-400 hover:text-surface-600"
              >
                Reset
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ---------- Per-computer content ----------

function ComputerContentBuilder({
  config,
  onChange,
  siteId,
}: {
  config: Record<string, unknown>;
  onChange: (config: Record<string, unknown>) => void;
  siteId: string;
}) {
  const token = useAuthStore((s) => s.token);
  const queryClient = useQueryClient();
  const { contentItems } = useConfigData(siteId);
  // Images and documents (PDFs) can both be shown in the info bubble.
  const mediaContent = contentItems.filter((item) => item.type === 'image' || item.type === 'document');

  const content = (config.content as ContentMap | undefined) || {};
  const categoryColors = (config.categoryColors as Record<string, string> | undefined) || {};
  const colorFor = (cat: string) => categoryColors[categoryKey(cat)] ?? DEFAULT_CATEGORY_COLORS[categoryKey(cat)];

  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [pickerTarget, setPickerTarget] = useState<PickTarget | null>(null);
  const [uploadTarget, setUploadTarget] = useState<PickTarget | null>(null);
  const [uploading, setUploading] = useState(false);
  const uploadRef = useRef<HTMLInputElement>(null);

  // Which computer sits on each marker (for collision warnings).
  const resolvedMarkers = useCallback(
    (comp: StaticComputer): number[] => {
      const m = content[comp.id]?.marker;
      return toMarkers(typeof m === 'number' ? m : comp.defaultMarker);
    },
    [content],
  );

  const markerUsage = useMemo(() => {
    const m = new Map<number, string[]>();
    for (const comp of COMPUTERS) {
      for (const marker of resolvedMarkers(comp)) {
        m.set(marker, [...(m.get(marker) || []), comp.id]);
      }
    }
    return m;
  }, [resolvedMarkers]);

  const setComputer = useCallback(
    (id: string, updater: (prev: ComputerContent) => ComputerContent) => {
      const prev = content[id] || {};
      onChange({ ...config, content: { ...content, [id]: updater(prev) } });
    },
    [config, content, onChange],
  );

  const setMarker = (id: string, marker: number | undefined) => {
    setComputer(id, (prev) => {
      const next = { ...prev };
      if (marker === undefined) delete next.marker;
      else next.marker = marker;
      return next;
    });
  };

  const setSignal = (id: string, signal: number | undefined) => {
    setComputer(id, (prev) => {
      const next = { ...prev };
      if (signal === undefined) delete next.signal;
      else next.signal = signal;
      return next;
    });
  };

  // Which computers claim each Lutron signal. Two computers sharing an instance
  // means tapping one lights the other's artifact, so flag it like markers.
  const signalUsage = useMemo(() => {
    const m = new Map<number, string[]>();
    for (const comp of COMPUTERS) {
      const s = content[comp.id]?.signal;
      if (typeof s !== 'number') continue;
      m.set(s, [...(m.get(s) || []), comp.id]);
    }
    return m;
  }, [content]);

  const setImages = useCallback(
    (id: string, section: string, items: HotspotItem[]) => {
      setComputer(id, (prev) => ({
        ...prev,
        images: { ...(prev.images || {}), [section]: items },
      }));
    },
    [setComputer],
  );

  const addItems = useCallback(
    (target: PickTarget, items: HotspotItem[]) => {
      const existingList = content[target.computerId]?.images?.[target.section] || [];
      const seen = new Set(existingList.map((i) => i.contentId || i.url));
      const fresh = items.filter((i) => !seen.has(i.contentId || i.url));
      if (fresh.length === 0) return;
      setImages(target.computerId, target.section, [...existingList, ...fresh]);
    },
    [content, setImages],
  );

  const removeItem = (target: PickTarget, iPos: number) => {
    const list = [...(content[target.computerId]?.images?.[target.section] || [])];
    list.splice(iPos, 1);
    setImages(target.computerId, target.section, list);
  };

  const setCaption = (target: PickTarget, iPos: number, caption: string) => {
    const list = [...(content[target.computerId]?.images?.[target.section] || [])];
    if (!list[iPos]) return;
    list[iPos] = { ...list[iPos], caption };
    setImages(target.computerId, target.section, list);
  };

  const openUploadDialog = (target: PickTarget) => {
    setUploadTarget(target);
    uploadRef.current?.click();
  };

  const handleUploadFiles = useCallback(
    async (files: FileList) => {
      if (!siteId || !uploadTarget || files.length === 0) return;
      setUploading(true);

      const uploaded: HotspotItem[] = [];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        try {
          const baseName = file.name.replace(/\.[^.]+$/, '');
          const formData = new FormData();
          formData.append('file', file);
          formData.append('name', baseName);
          formData.append('site_id', siteId);

          const result = await new Promise<{ id: string; url: string; name: string }>((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open('POST', '/api/content?skip_app_refresh=true');
            if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
            xhr.addEventListener('load', () => {
              if (xhr.status >= 200 && xhr.status < 300) {
                resolve(JSON.parse(xhr.responseText).data);
              } else {
                reject(new Error('Upload failed'));
              }
            });
            xhr.addEventListener('error', () => reject(new Error('Network error')));
            xhr.send(formData);
          });

          uploaded.push({ url: result.url, caption: result.name || baseName, contentId: result.id });
        } catch {
          // Continue with remaining files.
        }
      }

      if (uploaded.length > 0) {
        addItems(uploadTarget, uploaded);
        queryClient.invalidateQueries({ queryKey: ['content', siteId] });
      }

      setUploading(false);
      setUploadTarget(null);
      if (uploadRef.current) uploadRef.current.value = '';
    },
    [siteId, uploadTarget, token, queryClient, addItems],
  );

  const q = query.trim().toLowerCase();
  const visible = COMPUTERS.filter((c) => {
    if (catFilter && categoryKey(c.category) !== catFilter) return false;
    if (q && !c.name.toLowerCase().includes(q)) return false;
    return true;
  });

  const totalImages = (id: string) =>
    Object.values(content[id]?.images || {}).reduce((n, arr) => n + arr.length, 0);

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-indigo-50 border border-indigo-100 p-3 text-sm text-indigo-700">
        Names, categories and sections are fixed. For each computer, just upload images or PDFs (or pick
        from the library) into its sections and set captions. Multi-page PDFs can be paged through in the
        bubble. Each computer already maps to a{' '}
        <strong>+</strong> marker on the banner — change it only if a bubble points at the wrong computer.
      </div>

      {/* filters */}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-surface-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search computers…"
            className={`${INPUT_CLS} pl-9`}
          />
        </div>
        <select value={catFilter} onChange={(e) => setCatFilter(e.target.value)} className={`${INPUT_CLS} sm:max-w-[220px]`}>
          <option value="">All categories</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
      </div>

      <div className="space-y-3">
        {visible.map((comp) => {
          const isCollapsed = collapsed[comp.id] !== false; // collapsed by default
          const markers = resolvedMarkers(comp);
          const collision = markers.some((mk) => (markerUsage.get(mk) || []).some((id) => id !== comp.id));
          const imgCount = totalImages(comp.id);
          const signal = content[comp.id]?.signal;
          const signalCollision =
            typeof signal === 'number' && (signalUsage.get(signal) || []).some((id) => id !== comp.id);
          return (
            <div key={comp.id} className="border border-surface-200 rounded-2xl bg-white overflow-hidden">
              <div className="px-4 py-3 bg-surface-50 border-b border-surface-100 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setCollapsed((p) => ({ ...p, [comp.id]: !isCollapsed }))}
                  className="p-1 text-surface-400 hover:text-surface-600 transition-colors"
                >
                  {isCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </button>
                <div
                  className="h-8 w-8 rounded-lg flex items-center justify-center text-surface-700 shrink-0 border border-black/5"
                  style={{ background: colorFor(comp.category) }}
                >
                  <Monitor className="h-4 w-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-surface-800 truncate">{comp.name}</div>
                  <div className="text-[10px] text-surface-400 uppercase tracking-wider">
                    {categoryKey(comp.category)} · {markers.length ? `Marker ${fmtMarkers(markers)}` : 'No marker'} · {imgCount} image{imgCount === 1 ? '' : 's'}{signal === undefined ? '' : ` · Signal ${signal}`}
                  </div>
                </div>
                {(collision || signalCollision) && (
                  <span
                    title={collision ? 'Two computers share this marker' : 'Two computers share this Lutron signal'}
                    className="text-amber-500"
                  >
                    <AlertTriangle className="h-4 w-4" />
                  </span>
                )}
              </div>

              {!isCollapsed && (
                <div className="p-4 space-y-4">
                  {/* marker mapping */}
                  <div>
                    <label className={LABEL_CLS}>Banner Marker</label>
                    <select
                      value={content[comp.id]?.marker === undefined ? 'default' : String(content[comp.id]?.marker)}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v === 'default') setMarker(comp.id, undefined);
                        else setMarker(comp.id, parseInt(v, 10));
                      }}
                      className={INPUT_CLS}
                    >
                      <option value="default">
                        Default ({toMarkers(comp.defaultMarker).length ? `Marker ${fmtMarkers(toMarkers(comp.defaultMarker))}` : 'no marker'})
                      </option>
                      <option value="-1">Hidden (no marker)</option>
                      {Array.from({ length: MARKER_COUNT }, (_, i) => (
                        <option key={i} value={i}>Marker #{i + 1}</option>
                      ))}
                    </select>
                    {collision && (
                      <p className="text-xs text-amber-600 mt-1">
                        Another computer is also on this marker — only one will show. Reassign one of them.
                      </p>
                    )}
                  </div>

                  {/* Lutron light */}
                  <div>
                    <label className={LABEL_CLS}>Lutron Signal (BACnet instance)</label>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={signal === undefined ? '' : String(signal)}
                      onChange={(e) => {
                        const v = e.target.value.trim();
                        if (v === '') {
                          setSignal(comp.id, undefined);
                          return;
                        }
                        const n = parseInt(v, 10);
                        setSignal(comp.id, Number.isFinite(n) && n >= 0 ? n : undefined);
                      }}
                      placeholder="e.g. 101 — leave blank if this computer has no light"
                      className={INPUT_CLS}
                    />
                    <p className="text-xs text-surface-400 mt-1">
                      The object instance from the Lutron points list. Its light comes on while this
                      computer&rsquo;s bubble is open, and is released back to Lutron when it closes.
                    </p>
                    {signalCollision && (
                      <p className="text-xs text-amber-600 mt-1">
                        Another computer uses this same signal — tapping one will light the other&rsquo;s artifact.
                      </p>
                    )}
                  </div>

                  {/* fixed sections */}
                  {comp.sections.map((section) => {
                    const items = content[comp.id]?.images?.[section] || [];
                    const target: PickTarget = { computerId: comp.id, section };
                    return (
                      <div key={section} className="border border-surface-200 rounded-xl p-3 space-y-3">
                        <div className="text-sm font-semibold text-surface-700">{section}</div>

                        {items.length > 0 && (
                          <div className="space-y-1.5">
                            {items.map((item, iPos) => (
                              <div
                                key={`${item.contentId || item.url}-${iPos}`}
                                className="flex items-center gap-2 px-3 py-2 rounded-xl bg-surface-50 border border-surface-100"
                              >
                                <div className="h-10 w-10 rounded-lg bg-surface-200 overflow-hidden shrink-0 flex items-center justify-center">
                                  {isPdfUrl(item.url) ? (
                                    <span className="text-[9px] font-bold text-red-500">PDF</span>
                                  ) : isTiffUrl(item.url) ? (
                                    <TiffImage url={item.url} alt="" className="w-full h-full object-cover" maxSize={128} />
                                  ) : (
                                    <img src={item.url} alt="" className="w-full h-full object-cover" />
                                  )}
                                </div>
                                <input
                                  type="text"
                                  value={item.caption || ''}
                                  onChange={(e) => setCaption(target, iPos, e.target.value)}
                                  placeholder="Caption, e.g. Wipro series 86 Brochure"
                                  className={`${INPUT_CLS} flex-1`}
                                />
                                <button
                                  type="button"
                                  onClick={() => removeItem(target, iPos)}
                                  className="p-1 text-red-400 hover:text-red-600 transition-colors"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => setPickerTarget(target)}
                            className="flex-1 flex items-center justify-center gap-2 py-2 rounded-xl border-2 border-dashed border-surface-200 text-sm font-medium text-surface-500 hover:text-primary-600 hover:border-primary-300 transition-colors"
                          >
                            <Plus className="h-4 w-4" /> Add from Library
                          </button>
                          <button
                            type="button"
                            disabled={uploading}
                            onClick={() => openUploadDialog(target)}
                            className="flex items-center gap-2 px-4 py-2 rounded-xl border-2 border-dashed border-surface-200 text-sm font-medium text-surface-500 hover:text-emerald-600 hover:border-emerald-300 transition-colors disabled:opacity-50"
                          >
                            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                            Upload
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}

        {visible.length === 0 && (
          <div className="text-center py-8 text-surface-400 bg-surface-50 rounded-2xl border-2 border-dashed border-surface-200">
            <Monitor className="h-8 w-8 mx-auto mb-2 opacity-40" />
            <div className="text-sm font-medium">No computers match your filters</div>
          </div>
        )}
      </div>

      <input
        ref={uploadRef}
        type="file"
        multiple
        accept="image/*,application/pdf"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            handleUploadFiles(e.target.files);
          }
        }}
      />

      {pickerTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30" onClick={() => setPickerTarget(null)}>
          <div className="bg-white rounded-2xl shadow-2xl w-[520px] max-h-[70vh] overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="px-5 py-4 border-b border-surface-200">
              <h3 className="font-semibold text-surface-800">Add Images</h3>
              <p className="text-xs text-surface-400 mt-1">Select images to add to this section.</p>
            </div>
            <SearchableContentMultiPicker
              selectedIds={[]}
              onChange={(ids) => {
                const selected = ids
                  .map((contentId) => {
                    const item = contentItems.find((c) => c.id === contentId);
                    return { url: item?.url || '', caption: item?.name || '', contentId };
                  })
                  .filter((i) => i.url);
                addItems(pickerTarget, selected);
                setPickerTarget(null);
              }}
              contentItems={mediaContent}
              label=""
            />
            <div className="px-5 py-3 border-t border-surface-200 flex justify-end">
              <button
                type="button"
                onClick={() => setPickerTarget(null)}
                className="px-4 py-2 text-sm font-medium text-surface-600 hover:text-surface-800 transition-colors"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function Custom11ComputersConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { numberField, note } = useFieldHelpers(config, onChange);

  const set = (key: string, value: unknown) => onChange({ ...config, [key]: value });
  const direction = (config.direction as string) === 'right' ? 'right' : 'left';
  const backgroundColor = (config.backgroundColor as string) || '#606AA5';
  // The rejoin delay only has meaning while multi user is selected, so it is
  // revealed by the mode rather than sitting there inert.
  const multiUser = Boolean(config.multiUser);
  const userMode = multiUser ? 'multi' : 'single';

  return (
    <ConfigPageLayout sections={SECTIONS}>

      {/* Scroll */}
      <ConfigSection id="scroll" title="Scroll Behavior" accentColor="#606AA5"
        description="The banner is fitted to the screen height and scrolls sideways, looping seamlessly.">
        <div className="space-y-4">
          <SegmentedControl
            label="Direction"
            value={direction}
            options={DIRECTION_OPTIONS}
            onChange={(v) => set('direction', v)}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {numberField('speed', 'Scroll Speed (px/sec)', { min: 5, max: 600 })}
            {numberField('bubbleTimeoutSec', 'Bubble Auto-Close (sec)', { min: 5, max: 300 })}
          </div>
        </div>
      </ConfigSection>

      {/* Two-Person Mode */}
      <ConfigSection id="multiuser" title="Two-Person Mode" accentColor="#0891b2"
        description="Choose whether one or two visitors can use the banner at the same time.">
        <div className="space-y-4">
          <SegmentedControl
            label="Mode"
            value={userMode}
            options={USER_MODE_OPTIONS}
            onChange={(v) => set('multiUser', v === 'multi')}
          />
          {note(
            'Single User: one shared scrolling banner for the whole screen. Multi User: two fingers '
            + 'landing on opposite halves of the screen at the same moment split the banner into two '
            + 'halves that scroll and open info bubbles independently. Once both sides go idle they '
            + 'drift back together and rejoin as one banner — no jump or cut.',
          )}
          {multiUser && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {numberField('idleMergeSec', 'Rejoin After Idle (sec)', { min: 3, max: 300 })}
            </div>
          )}
        </div>
      </ConfigSection>

      {/* Category Colors */}
      <ConfigSection id="categories" title="Category Colors" accentColor="#8FC964"
        description="Each computer's info bubble is coloured by its category. Adjust the colours here.">
        <CategoryColorEditor config={config} onChange={onChange} />
      </ConfigSection>

      {/* Computers */}
      <ConfigSection id="computers" title="Computers (Images)" accentColor="#d97706"
        description="Upload images with captions into each computer's fixed sections. Names and sections are hardcoded.">
        <ComputerContentBuilder config={config} onChange={onChange} siteId={siteId} />
      </ConfigSection>

      {/* Display */}
      <ConfigSection id="display" title="Display" accentColor="#7c3aed"
        description="Fill color shown behind the banner (matches the artwork background).">
        <div>
          <label className={LABEL_CLS}>Background Color</label>
          <div className="flex items-center gap-2">
            <input type="color" value={backgroundColor}
              onChange={(e) => set('backgroundColor', e.target.value)}
              className="h-10 w-10 rounded-xl border border-surface-200 cursor-pointer p-0.5" />
            <input type="text" value={backgroundColor}
              onChange={(e) => set('backgroundColor', e.target.value)}
              className={`${INPUT_CLS} max-w-[130px] font-mono`} />
          </div>
        </div>
      </ConfigSection>

    </ConfigPageLayout>
  );
}
