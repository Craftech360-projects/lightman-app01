import { useCallback, useRef, useState } from 'react';
import { Monitor, Plus, Trash2, Upload, Loader2, ChevronDown, ChevronRight } from 'lucide-react';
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
import { SearchableContentMultiPicker } from '../SearchableContentPicker';
import { useAuthStore } from '../../stores/auth';

// ==========================================
// custom11-computers — Computers Banner config
// A wide SVG fitted to display height that auto-scrolls horizontally in a
// seamless loop. Each computer in the artwork has a "+" marker; this panel
// assigns each marker a title + dynamic sections of images with captions,
// shown in a speech-bubble popup on the display.
// ==========================================

const SECTIONS: SectionDef[] = [
  { id: 'scroll', title: 'Scroll', color: '#606AA5' },
  { id: 'computers', title: 'Computers', color: '#d97706' },
  { id: 'display', title: 'Display', color: '#7c3aed' },
];

const DIRECTION_OPTIONS = [
  { value: 'left', label: 'Left' },
  { value: 'right', label: 'Right' },
];

// Plus-icon slots baked from the artwork (see display data/hotspots.ts).
// pct = horizontal position along the banner; row disambiguates stacked
// computers in the same column (row 1 = topmost).
const HOTSPOT_SLOTS: { index: number; pct: number; row: number; rows: number }[] = [
  { index: 0, pct: 3.9, row: 1, rows: 1 },
  { index: 1, pct: 6.6, row: 1, rows: 1 },
  { index: 2, pct: 9, row: 1, rows: 1 },
  { index: 3, pct: 9.8, row: 1, rows: 1 },
  { index: 4, pct: 12.6, row: 2, rows: 2 },
  { index: 5, pct: 12.6, row: 1, rows: 2 },
  { index: 6, pct: 15.5, row: 1, rows: 1 },
  { index: 7, pct: 21.5, row: 1, rows: 1 },
  { index: 8, pct: 24.4, row: 1, rows: 1 },
  { index: 9, pct: 27.5, row: 2, rows: 2 },
  { index: 10, pct: 27.6, row: 1, rows: 2 },
  { index: 11, pct: 30.5, row: 1, rows: 4 },
  { index: 12, pct: 30.5, row: 3, rows: 4 },
  { index: 13, pct: 30.5, row: 4, rows: 4 },
  { index: 14, pct: 30.6, row: 2, rows: 4 },
  { index: 15, pct: 33.3, row: 1, rows: 1 },
  { index: 16, pct: 36.4, row: 1, rows: 1 },
  { index: 17, pct: 39.4, row: 1, rows: 2 },
  { index: 18, pct: 39.4, row: 2, rows: 2 },
  { index: 19, pct: 42.4, row: 1, rows: 1 },
  { index: 20, pct: 45.3, row: 1, rows: 1 },
  { index: 21, pct: 51.2, row: 2, rows: 2 },
  { index: 22, pct: 51.3, row: 1, rows: 2 },
  { index: 23, pct: 54.2, row: 3, rows: 3 },
  { index: 24, pct: 54.2, row: 1, rows: 3 },
  { index: 25, pct: 54.2, row: 2, rows: 3 },
  { index: 26, pct: 57.2, row: 4, rows: 4 },
  { index: 27, pct: 57.2, row: 2, rows: 4 },
  { index: 28, pct: 57.2, row: 1, rows: 4 },
  { index: 29, pct: 57.4, row: 3, rows: 4 },
  { index: 30, pct: 60.2, row: 1, rows: 1 },
  { index: 31, pct: 63.2, row: 1, rows: 2 },
  { index: 32, pct: 63.2, row: 2, rows: 2 },
  { index: 33, pct: 78.1, row: 1, rows: 1 },
  { index: 34, pct: 81.2, row: 1, rows: 1 },
  { index: 35, pct: 92.8, row: 2, rows: 2 },
  { index: 36, pct: 92.9, row: 1, rows: 2 },
  { index: 37, pct: 95.7, row: 1, rows: 1 },
];

function slotLabel(slot: { index: number; pct: number; row: number; rows: number }): string {
  const pos = `${slot.pct}% along banner`;
  const row = slot.rows > 1 ? `, row ${slot.row} of ${slot.rows}` : '';
  return `Marker #${slot.index + 1} — ${pos}${row}`;
}

interface HotspotItem {
  url: string;
  caption?: string;
  contentId?: string;
}

interface HotspotSection {
  id: string;
  label: string;
  items: HotspotItem[];
}

interface Hotspot {
  index: number;
  title: string;
  sections: HotspotSection[];
}

interface PickTarget {
  hotspotPos: number; // position in the hotspots array
  sectionPos: number;
}

function HotspotBuilder({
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
  const imageContent = contentItems.filter((item) => item.type === 'image');

  const hotspots = (config.hotspots as Hotspot[] | undefined) || [];
  const usedIndexes = new Set(hotspots.map((h) => h.index));
  const freeSlots = HOTSPOT_SLOTS.filter((s) => !usedIndexes.has(s.index));

  const [addIndex, setAddIndex] = useState<string>('');
  const [collapsed, setCollapsed] = useState<Record<number, boolean>>({});
  const [pickerTarget, setPickerTarget] = useState<PickTarget | null>(null);
  const [uploadTarget, setUploadTarget] = useState<PickTarget | null>(null);
  const [uploading, setUploading] = useState(false);
  const uploadRef = useRef<HTMLInputElement>(null);

  const setHotspots = useCallback((next: Hotspot[]) => {
    onChange({ ...config, hotspots: next });
  }, [config, onChange]);

  const updateHotspot = (pos: number, updated: Hotspot) => {
    const next = [...hotspots];
    next[pos] = updated;
    setHotspots(next);
  };

  const addHotspot = () => {
    const idx = addIndex === '' ? freeSlots[0]?.index : parseInt(addIndex, 10);
    if (idx === undefined || usedIndexes.has(idx)) return;
    setHotspots([...hotspots, { index: idx, title: '', sections: [{ id: `sec-${Date.now()}`, label: 'Images', items: [] }] }]);
    setAddIndex('');
  };

  const removeHotspot = (pos: number) => {
    const next = [...hotspots];
    next.splice(pos, 1);
    setHotspots(next);
  };

  const addSection = (pos: number) => {
    const h = hotspots[pos];
    updateHotspot(pos, {
      ...h,
      sections: [...h.sections, { id: `sec-${Date.now()}`, label: '', items: [] }],
    });
  };

  const updateSection = (pos: number, sPos: number, updated: HotspotSection) => {
    const h = hotspots[pos];
    const sections = [...h.sections];
    sections[sPos] = updated;
    updateHotspot(pos, { ...h, sections });
  };

  const removeSection = (pos: number, sPos: number) => {
    const h = hotspots[pos];
    const sections = [...h.sections];
    sections.splice(sPos, 1);
    updateHotspot(pos, { ...h, sections });
  };

  const addItems = useCallback((target: PickTarget, items: HotspotItem[]) => {
    const h = hotspots[target.hotspotPos];
    if (!h) return;
    const section = h.sections[target.sectionPos];
    if (!section) return;
    const existing = new Set(section.items.map((i) => i.contentId || i.url));
    const fresh = items.filter((i) => !existing.has(i.contentId || i.url));
    const sections = [...h.sections];
    sections[target.sectionPos] = { ...section, items: [...section.items, ...fresh] };
    updateHotspot(target.hotspotPos, { ...h, sections });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hotspots]);

  const removeItem = (pos: number, sPos: number, iPos: number) => {
    const h = hotspots[pos];
    const section = h.sections[sPos];
    const items = [...section.items];
    items.splice(iPos, 1);
    updateSection(pos, sPos, { ...section, items });
  };

  const setCaption = (pos: number, sPos: number, iPos: number, caption: string) => {
    const h = hotspots[pos];
    const section = h.sections[sPos];
    const items = [...section.items];
    items[iPos] = { ...items[iPos], caption };
    updateSection(pos, sPos, { ...section, items });
  };

  const openUploadDialog = (target: PickTarget) => {
    setUploadTarget(target);
    uploadRef.current?.click();
  };

  const handleUploadFiles = useCallback(async (files: FileList) => {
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
  }, [siteId, uploadTarget, token, queryClient, addItems]);

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-indigo-50 border border-indigo-100 p-3 text-sm text-indigo-700">
        Each computer on the banner has a <strong>+</strong> marker. Pick a marker, give it the
        computer&apos;s name, then add sections (e.g. Brochure, Advertisements, Images, In the news)
        with images and captions. Markers without content are not tappable on the display.
      </div>

      {hotspots.length === 0 && (
        <div className="text-center py-8 text-surface-400 bg-surface-50 rounded-2xl border-2 border-dashed border-surface-200">
          <Monitor className="h-8 w-8 mx-auto mb-2 opacity-40" />
          <div className="text-sm font-medium">No computers configured yet</div>
          <div className="text-xs mt-1">Add your first one below</div>
        </div>
      )}

      <div className="space-y-3">
        {hotspots.map((h, pos) => {
          const slot = HOTSPOT_SLOTS.find((s) => s.index === h.index);
          const isCollapsed = collapsed[h.index];
          return (
            <div key={h.index} className="border border-surface-200 rounded-2xl bg-white overflow-hidden">
              <div className="px-4 py-3 bg-surface-50 border-b border-surface-100 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setCollapsed((prev) => ({ ...prev, [h.index]: !prev[h.index] }))}
                  className="p-1 text-surface-400 hover:text-surface-600 transition-colors"
                >
                  {isCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </button>
                <div className="h-8 w-8 rounded-lg bg-amber-100 flex items-center justify-center text-amber-600 shrink-0">
                  <Monitor className="h-4 w-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-surface-800 truncate">
                    {h.title || 'Untitled computer'}
                  </div>
                  <div className="text-[10px] text-surface-400 uppercase tracking-wider">
                    {slot ? slotLabel(slot) : `Marker #${h.index + 1}`}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => removeHotspot(pos)}
                  className="p-1.5 text-red-400 hover:text-red-600 rounded-lg hover:bg-red-50 transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>

              {!isCollapsed && (
                <div className="p-4 space-y-4">
                  <div>
                    <label className={LABEL_CLS}>Computer Title</label>
                    <input
                      type="text"
                      value={h.title}
                      onChange={(e) => updateHotspot(pos, { ...h, title: e.target.value })}
                      placeholder="e.g. WIPRO SERIES 86"
                      className={INPUT_CLS}
                    />
                  </div>

                  {h.sections.map((section, sPos) => (
                    <div key={section.id} className="border border-surface-200 rounded-xl p-3 space-y-3">
                      <div className="flex items-center gap-2">
                        <div className="flex-1">
                          <input
                            type="text"
                            value={section.label}
                            onChange={(e) => updateSection(pos, sPos, { ...section, label: e.target.value })}
                            placeholder="Section name, e.g. Brochure"
                            className={INPUT_CLS}
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => removeSection(pos, sPos)}
                          className="p-1.5 text-red-400 hover:text-red-600 rounded-lg hover:bg-red-50 transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {section.items.length > 0 && (
                        <div className="space-y-1.5">
                          {section.items.map((item, iPos) => (
                            <div
                              key={`${item.contentId || item.url}-${iPos}`}
                              className="flex items-center gap-2 px-3 py-2 rounded-xl bg-surface-50 border border-surface-100"
                            >
                              <div className="h-10 w-10 rounded-lg bg-surface-200 overflow-hidden shrink-0">
                                <img src={item.url} alt="" className="w-full h-full object-cover" />
                              </div>
                              <input
                                type="text"
                                value={item.caption || ''}
                                onChange={(e) => setCaption(pos, sPos, iPos, e.target.value)}
                                placeholder="Caption, e.g. Wipro series 86 Brochure"
                                className={`${INPUT_CLS} flex-1`}
                              />
                              <button
                                type="button"
                                onClick={() => removeItem(pos, sPos, iPos)}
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
                          onClick={() => setPickerTarget({ hotspotPos: pos, sectionPos: sPos })}
                          className="flex-1 flex items-center justify-center gap-2 py-2 rounded-xl border-2 border-dashed border-surface-200 text-sm font-medium text-surface-500 hover:text-primary-600 hover:border-primary-300 transition-colors"
                        >
                          <Plus className="h-4 w-4" /> Add from Library
                        </button>
                        <button
                          type="button"
                          disabled={uploading}
                          onClick={() => openUploadDialog({ hotspotPos: pos, sectionPos: sPos })}
                          className="flex items-center gap-2 px-4 py-2 rounded-xl border-2 border-dashed border-surface-200 text-sm font-medium text-surface-500 hover:text-emerald-600 hover:border-emerald-300 transition-colors disabled:opacity-50"
                        >
                          {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                          Upload
                        </button>
                      </div>
                    </div>
                  ))}

                  <button
                    type="button"
                    onClick={() => addSection(pos)}
                    className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl border-2 border-dashed border-surface-200 text-sm font-medium text-surface-500 hover:text-indigo-600 hover:border-indigo-300 transition-colors"
                  >
                    <Plus className="h-4 w-4" /> Add Section
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {freeSlots.length > 0 && (
        <div className="flex gap-2">
          <select
            value={addIndex}
            onChange={(e) => setAddIndex(e.target.value)}
            className={`${INPUT_CLS} flex-1`}
          >
            <option value="">Select a + marker…</option>
            {freeSlots.map((s) => (
              <option key={s.index} value={s.index}>{slotLabel(s)}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={addHotspot}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-primary-600 text-white text-sm font-medium hover:bg-primary-700 transition-colors"
          >
            <Plus className="h-4 w-4" /> Add Computer
          </button>
        </div>
      )}

      <input
        ref={uploadRef}
        type="file"
        multiple
        accept="image/*"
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
                const selected = ids.map((contentId) => {
                  const content = contentItems.find((item) => item.id === contentId);
                  return {
                    url: content?.url || '',
                    caption: content?.name || '',
                    contentId,
                  };
                }).filter((i) => i.url);
                addItems(pickerTarget, selected);
                setPickerTarget(null);
              }}
              contentItems={imageContent}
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
  const { numberField } = useFieldHelpers(config, onChange);

  const set = (key: string, value: unknown) => onChange({ ...config, [key]: value });
  const direction = (config.direction as string) === 'right' ? 'right' : 'left';
  const backgroundColor = (config.backgroundColor as string) || '#606AA5';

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

      {/* Computers */}
      <ConfigSection id="computers" title="Computers (Info Bubbles)" accentColor="#d97706"
        description="Content shown when a + marker is tapped: title, sections, and images with captions.">
        <HotspotBuilder config={config} onChange={onChange} siteId={siteId} />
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
