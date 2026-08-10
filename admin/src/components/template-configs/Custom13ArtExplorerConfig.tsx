import { useEffect, useRef, useState } from 'react';
import { X, ChevronUp, ChevronDown, Film, Image as ImageIcon, FileText, Music, Plus } from 'lucide-react';
import {
  useFieldHelpers, useConfigData, ContentMultiUpload, IdleScreenToggle,
  INPUT_CLS, ConfigSection, ConfigPageLayout, type ConfigPanelProps, type SectionDef,
} from './SharedConfigFields';
import { SearchableContentMultiPicker } from '../SearchableContentPicker';
import { formatFileSize } from '../../lib/utils';

// ==========================================
// custom13-art-explorer — Art Explorer config
//
// The display template (display/src/templates/custom/custom13-art-explorer)
// browses a playlist: an attract loop over the media, a card grid, then
// photo / video / document detail surfaces. Every field below maps to a
// property ArtExplorerConfig actually reads — nothing decorative.
//
// Per-item caption + category are stored in _captions / _categories and are
// written onto the playlist item's `config` on save (AppEditorPage). The
// display surfaces them via item.metadata (display/src/lib/api.ts spreads the
// item config into metadata), which is what GalleryCard reads for its title
// and category eyebrow.
// ==========================================

function TypeGlyph({ type }: { type: string }) {
  const cls = 'h-5 w-5';
  if (type === 'video') return <Film className={`${cls} text-blue-500`} />;
  if (type === 'audio') return <Music className={`${cls} text-pink-500`} />;
  if (type === 'image') return <ImageIcon className={`${cls} text-emerald-500`} />;
  return <FileText className={`${cls} text-surface-400`} />;
}

const GRID_COLUMN_OPTIONS = [
  { value: '0', label: 'Auto (fit to screen)' },
  { value: '2', label: '2 columns' },
  { value: '3', label: '3 columns' },
  { value: '4', label: '4 columns' },
  { value: '5', label: '5 columns' },
];

// Only the transitions the attract loop actually implements — the shared
// TRANSITION_OPTIONS list offers a plain "slide" that no player handles.
// One dissolve, not two: the old pair ('smooth' cross-fade and a 'stepped'
// variant) were a distinction without a use, and the stepped one strobed.
// 'fade' stays the stored value so existing device configs keep working.
const TRANSITION_OPTIONS = [
  { value: 'fade', label: 'Dissolve' },
  { value: 'slide-left', label: 'Slide Left' },
  { value: 'slide-right', label: 'Slide Right' },
  { value: 'none', label: 'None — hard cut' },
];

const SECTIONS: SectionDef[] = [
  { id: 'general', title: 'General', color: '#2563eb' },
  { id: 'content', title: 'Content', color: '#c2185b' },
  { id: 'categories', title: 'Categories', color: '#b45309' },
  { id: 'attract', title: 'Attract Loop', color: '#7c3aed' },
  { id: 'viewers', title: 'Viewers', color: '#4f46e5' },
  { id: 'idle', title: 'Idle Screen', color: '#0891b2' },
];

export function Custom13ArtExplorerConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { numberField, selectField, checkboxField, note } = useFieldHelpers(config, onChange);
  const { contentItems, images, videos, playlistDetail } = useConfigData(siteId, 'custom13-art-explorer', config);

  // One-time sync: seed _selectedContentIds (plus captions/categories) from the
  // saved playlist so re-opening the editor shows what the display is showing.
  const seededRef = useRef(false);
  useEffect(() => {
    if (playlistDetail && !seededRef.current && !(config._selectedContentIds as string[] | undefined)?.length) {
      const ids = playlistDetail.items.map((item) => item.contentId);
      const caps: Record<string, string> = {};
      const cats: Record<string, string> = {};
      playlistDetail.items.forEach((item) => {
        const itemConfig = item.config as Record<string, unknown> | null | undefined;
        const cap = itemConfig?.caption;
        if (typeof cap === 'string' && cap) caps[item.contentId] = cap;
        const cat = itemConfig?.category;
        if (typeof cat === 'string' && cat) cats[item.contentId] = cat;
      });
      if (ids.length > 0) {
        onChange({ ...config, _selectedContentIds: ids, _captions: caps, _categories: cats });
        seededRef.current = true;
      }
    }
  }, [playlistDetail]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectedIds = (config._selectedContentIds as string[]) || [];
  const captions = (config._captions as Record<string, string>) || {};
  const categories = (config._categories as Record<string, string>) || {};

  const selectedContent = selectedIds
    .map((cid) => contentItems.find((c) => c.id === cid))
    .filter((c): c is (typeof contentItems)[number] => Boolean(c));

  const setCaption = (contentId: string, text: string) =>
    onChange({ ...config, _captions: { ...captions, [contentId]: text } });
  const setCategory = (contentId: string, text: string) =>
    onChange({ ...config, _categories: { ...categories, [contentId]: text } });

  // Newly uploaded items go to the TOP so they're immediately visible.
  const handleUploaded = (ids: string[]) => {
    const fresh = ids.filter((id) => !selectedIds.includes(id));
    onChange({ ...config, _selectedContentIds: [...fresh, ...selectedIds] });
  };

  const removeItem = (contentId: string) =>
    onChange({ ...config, _selectedContentIds: selectedIds.filter((x) => x !== contentId) });

  const moveItem = (from: number, to: number) => {
    if (to < 0 || to >= selectedIds.length) return;
    const next = [...selectedIds];
    const [m] = next.splice(from, 1);
    next.splice(to, 0, m);
    onChange({ ...config, _selectedContentIds: next });
  };

  // "Add from Library" — pick media already uploaded to this site instead of
  // re-uploading it. Captions/categories are keyed by content id, so an item
  // removed and re-added keeps whatever was typed for it.
  const [pickerOpen, setPickerOpen] = useState(false);

  // The distinct categories actually in use — these become the filter chips
  // shown above the grid on the display.
  const usedCategories = Array.from(
    new Set(selectedIds.map((id) => (categories[id] || '').trim()).filter(Boolean))
  );

  return (
    <ConfigPageLayout sections={SECTIONS}>

      {/* General */}
      <ConfigSection id="general" title="General" accentColor="#2563eb"
        description="Gallery heading and how long before the attract loop returns">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-semibold text-surface-700 mb-1.5">Gallery Title</label>
            <input
              type="text"
              value={(config.name as string) || ''}
              onChange={(e) => onChange({ ...config, name: e.target.value })}
              placeholder="e.g. Modern Art Explorer"
              className={INPUT_CLS}
            />
          </div>
          {numberField('inactivityTimeout', 'Idle Timeout (sec)', { min: 5, max: 120 })}
        </div>
        {note('The gallery title appears above the card grid. After the idle timeout with no touch, the display returns to the full-screen attract loop.')}
      </ConfigSection>

      {/* Content */}
      <ConfigSection id="content" title="Content" accentColor="#c2185b"
        description="Add media and write a caption for each — this is the browse order">
        <div className="flex items-center justify-between gap-3 mb-3">
          <p className="text-sm text-surface-500">
            Add media (image, video, PDF, TIFF) from the library or upload new, then caption and categorise each item.
          </p>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="flex items-center gap-2 px-4 py-2 rounded-xl border border-surface-200 text-sm font-medium text-surface-600 hover:text-primary-600 hover:border-primary-300 transition-colors"
            >
              <Plus className="h-4 w-4" /> Add from Library
            </button>
            <ContentMultiUpload
              siteId={siteId}
              appName={config._appName as string | undefined}
              onUploaded={handleUploaded}
            />
          </div>
        </div>

        {selectedContent.length === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-surface-400 border border-dashed border-surface-200 rounded-2xl">
            No media yet. Click <span className="font-medium text-surface-500">Add from Library</span> or <span className="font-medium text-surface-500">Upload media</span> to begin.
          </div>
        ) : (
          <div className="space-y-2.5">
            {selectedContent.map((c, idx) => (
              <div key={c.id} className="flex items-start gap-3 p-3 rounded-2xl border border-surface-200 bg-surface-50/60">
                {/* Order controls */}
                <div className="flex flex-col items-center gap-0.5 pt-2 shrink-0">
                  <button type="button" onClick={() => moveItem(idx, idx - 1)} disabled={idx === 0}
                    className="text-surface-400 hover:text-surface-600 disabled:opacity-30 transition-colors" title="Move up" aria-label="Move up">
                    <ChevronUp className="h-4 w-4" />
                  </button>
                  <span className="text-xs text-surface-400 tabular-nums">{idx + 1}</span>
                  <button type="button" onClick={() => moveItem(idx, idx + 1)} disabled={idx === selectedContent.length - 1}
                    className="text-surface-400 hover:text-surface-600 disabled:opacity-30 transition-colors" title="Move down" aria-label="Move down">
                    <ChevronDown className="h-4 w-4" />
                  </button>
                </div>

                {/* Thumbnail */}
                <div className="h-14 w-20 rounded-lg bg-surface-100 shrink-0 overflow-hidden flex items-center justify-center">
                  {c.type === 'image'
                    ? <img src={c.url} alt="" loading="lazy" className="h-full w-full object-cover" />
                    : <TypeGlyph type={c.type} />}
                </div>

                {/* Name + caption + category */}
                <div className="flex-1 min-w-0 space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-surface-800 truncate" title={c.name}>{c.name}</span>
                    <span className="text-[11px] uppercase tracking-wide text-surface-400 shrink-0">{c.type}</span>
                    <span className="text-[11px] text-surface-400 shrink-0">{formatFileSize(c.file_size)}</span>
                  </div>
                  <input
                    type="text"
                    value={captions[c.id] || ''}
                    onChange={(e) => setCaption(c.id, e.target.value)}
                    placeholder="Caption — the title shown on this card…"
                    className={INPUT_CLS}
                  />
                  <input
                    type="text"
                    value={categories[c.id] || ''}
                    onChange={(e) => setCategory(c.id, e.target.value)}
                    placeholder="Category (optional) — e.g. Sculpture"
                    className={INPUT_CLS}
                    list="custom13-category-suggestions"
                  />
                </div>

                {/* Remove */}
                <button type="button" onClick={() => removeItem(c.id)}
                  className="p-1.5 mt-1 text-surface-400 hover:text-red-500 transition-colors shrink-0" title="Remove" aria-label="Remove item">
                  <X className="h-4 w-4" />
                </button>
              </div>
            ))}

            {/* Re-use already-typed categories as autocomplete suggestions. */}
            <datalist id="custom13-category-suggestions">
              {usedCategories.map((cat) => <option key={cat} value={cat} />)}
            </datalist>

            <p className="text-sm text-surface-400">
              {selectedContent.length} item{selectedContent.length === 1 ? '' : 's'}
            </p>
          </div>
        )}

        {/* Add-from-Library picker */}
        {pickerOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30" onClick={() => setPickerOpen(false)}>
            <div className="bg-white rounded-2xl shadow-2xl w-[500px] max-h-[70vh] overflow-hidden flex flex-col" onClick={(e) => e.stopPropagation()}>
              <div className="px-5 py-4 border-b border-surface-200">
                <h3 className="font-semibold text-surface-800">Add Media from Library</h3>
                <p className="text-xs text-surface-400 mt-1">Select media to add to the gallery</p>
              </div>
              <SearchableContentMultiPicker
                label=""
                contentItems={contentItems}
                selectedIds={selectedIds}
                onChange={(ids) => onChange({ ...config, _selectedContentIds: ids })}
              />
              <div className="px-5 py-3 border-t border-surface-200 flex justify-end">
                <button
                  type="button"
                  onClick={() => setPickerOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-surface-600 hover:text-surface-800 transition-colors"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        )}
      </ConfigSection>

      {/* Categories */}
      <ConfigSection id="categories" title="Categories" accentColor="#b45309"
        description="Filter chips shown above the grid">
        {usedCategories.length === 0 ? (
          note('No categories yet. Type a category on any item above and it becomes a filter chip on the display. Leave every item blank to hide the chips entirely.')
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {usedCategories.map((cat) => (
                <span key={cat}
                  className="px-3 py-1.5 rounded-full text-sm font-medium bg-amber-50 text-amber-700 border border-amber-200">
                  {cat}
                </span>
              ))}
            </div>
            {note('These chips are derived from the categories on your items. Visitors tap one to filter the grid; the attract loop always plays everything.')}
          </div>
        )}
      </ConfigSection>

      {/* Attract Loop */}
      <ConfigSection id="attract" title="Attract Loop" accentColor="#7c3aed"
        description="How the full-screen idle loop moves from one item to the next">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="max-w-[280px]">
            {selectField('transition', 'Transition Between Items', TRANSITION_OPTIONS)}
          </div>
          <div className="max-w-[280px]">
            {numberField('transitionDuration', 'Transition (ms)', { min: 0, max: 3000 })}
          </div>
        </div>
        {note('Dissolve fades the outgoing item out, then fades the incoming one in. Set None for an instant cut. Each item’s caption and category also appear over the bottom of the attract loop, matching the photo and video viewers.')}
      </ConfigSection>

      {/* Viewers */}
      <ConfigSection id="viewers" title="Viewers" accentColor="#4f46e5"
        description="Grid layout, video audio, and document reading behaviour">
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-semibold text-surface-700 mb-1.5">Grid Columns</label>
              {/* Stored as a number — GalleryGrid tests `columns > 0`. */}
              <select
                value={String((config.gridColumns as number) ?? 0)}
                onChange={(e) => onChange({ ...config, gridColumns: Number(e.target.value) })}
                className={INPUT_CLS}
              >
                {GRID_COLUMN_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </div>
            {numberField('documentHomeTimeoutSec', 'Document Idle Return (sec)', { min: 0, max: 600 })}
          </div>
          <div className="max-w-[280px]">
            {numberField('documentScrollSpeed', 'Document Auto-Scroll Speed (px/sec)', { min: 0, max: 300 })}
          </div>
          {checkboxField('audioEnabled', 'Enable Video Audio')}
          {note('Videos open in a full transport viewer. With audio disabled they stay muted. PDFs and TIFFs open in the scrollable reader and auto-scroll at the speed above (0 disables).')}
        </div>
      </ConfigSection>

      {/* Idle Screen */}
      <ConfigSection id="idle" title="Idle Screen" accentColor="#0891b2"
        description="Off-hours screen shown outside opening times">
        <IdleScreenToggle config={config} onChange={onChange} images={images} videos={videos} siteId={siteId} />
      </ConfigSection>

    </ConfigPageLayout>
  );
}
