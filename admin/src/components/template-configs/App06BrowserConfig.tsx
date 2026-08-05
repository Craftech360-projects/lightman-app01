import { useEffect, useRef, useState } from 'react';
import { X, ChevronUp, ChevronDown, Film, Image as ImageIcon, FileText, Music, Plus } from 'lucide-react';
import {
  useFieldHelpers, useConfigData, ContentMultiUpload, IdleScreenToggle,
  LABEL_CLS, INPUT_CLS, ConfigSection, ConfigPageLayout, type ConfigPanelProps, type SectionDef,
} from './SharedConfigFields';
import { DocumentBuilder } from './DocumentBuilder';
import { SearchableContentMultiPicker } from '../SearchableContentPicker';
import { TiffImage, isTiffUrl } from '../TiffImage';
import { formatFileSize } from '../../lib/utils';

const isPdfUrl = (url: string | undefined | null): boolean => !!url && /\.pdf($|\?|#)/i.test(url);

function TypeGlyph({ type }: { type: string }) {
  const cls = 'h-5 w-5';
  if (type === 'video') return <Film className={`${cls} text-blue-500`} />;
  if (type === 'audio') return <Music className={`${cls} text-pink-500`} />;
  if (type === 'image') return <ImageIcon className={`${cls} text-emerald-500`} />;
  return <FileText className={`${cls} text-surface-400`} />;
}

const LAYOUT_OPTIONS = [
  { value: 'grid', label: 'Grid' },
  { value: 'list', label: 'List' },
];

// Only the transitions the media browser's stage actually implements — the
// shared TRANSITION_OPTIONS list offers a plain "slide" that no player handles.
// One dissolve, not two: the old pair ('smooth' cross-fade and a 'stepped'
// variant) were a distinction without a use, and the stepped one strobed.
// 'fade' stays the stored value so existing device configs keep working.
const TRANSITION_OPTIONS = [
  { value: 'fade', label: 'Dissolve' },
  { value: 'slide-left', label: 'Slide Left' },
  { value: 'slide-right', label: 'Slide Right' },
  { value: 'none', label: 'None — hard cut' },
];

const AUDIO_OUTPUT_OPTIONS = [
  { value: 'none', label: 'No Audio Output' },
  { value: 'monophone', label: 'Monophone (handset)' },
  { value: 'screen', label: 'Screen Speakers' },
  { value: 'directional-speaker', label: 'Directional Speaker' },
];

const SECTIONS: SectionDef[] = [
  { id: 'general', title: 'General', color: '#2563eb' },
  { id: 'content', title: 'Content', color: '#c2185b' },
  { id: 'documents', title: 'Documents', color: '#4f46e5' },
  { id: 'media-types', title: 'Media Types', color: '#4f46e5' },
  { id: 'appearance', title: 'Appearance', color: '#7c3aed' },
  { id: 'audio', title: 'Audio', color: '#059669' },
  { id: 'idle', title: 'Idle Screen', color: '#0891b2' },
];

export function App06BrowserConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { numberField, selectField, checkboxField, note } = useFieldHelpers(config, onChange);
  const { contentItems, images, videos, playlistDetail } = useConfigData(siteId, 'app06-media-browser', config);

  // One-time sync: seed _selectedContentIds (and existing captions) from the playlist
  const seededRef = useRef(false);
  useEffect(() => {
    if (playlistDetail && !seededRef.current && !(config._selectedContentIds as string[] | undefined)?.length) {
      // Only standalone media seeds the flat Content list. Document pages (tagged with
      // documentIndex) belong to the Document Builder, which is persisted separately.
      const flat = playlistDetail.items.filter(
        (item) => (item.config as Record<string, unknown> | null | undefined)?.documentIndex === undefined
      );
      const ids = flat.map((item) => item.contentId);
      const caps: Record<string, string> = {};
      flat.forEach((item) => {
        const cap = (item.config as Record<string, unknown> | null | undefined)?.caption;
        if (typeof cap === 'string' && cap) caps[item.contentId] = cap;
      });
      if (ids.length > 0) {
        onChange({ ...config, _selectedContentIds: ids, _captions: caps });
        seededRef.current = true;
      }
    }
  }, [playlistDetail]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (key: string, value: unknown) => onChange({ ...config, [key]: value });

  // Per-file captions (keyed by content id) shown under each item on the display.
  const selectedIds = (config._selectedContentIds as string[]) || [];
  const captions = (config._captions as Record<string, string>) || {};
  const selectedContent = selectedIds
    .map((cid) => contentItems.find((c) => c.id === cid))
    .filter((c): c is (typeof contentItems)[number] => Boolean(c));
  const setCaption = (contentId: string, text: string) =>
    onChange({ ...config, _captions: { ...captions, [contentId]: text } });

  // Newly added items go to the TOP so they're immediately visible (otherwise a
  // new item lands below the fold and doesn't feel added). Reorder as needed after.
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

  // "Add from Library" — pick existing media without re-uploading.
  const [pickerOpen, setPickerOpen] = useState(false);

  return (
    <ConfigPageLayout sections={SECTIONS}>

      {/* General */}
      <ConfigSection id="general" title="General" accentColor="#2563eb"
        description="Layout and inactivity settings">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {selectField('layout', 'Layout', LAYOUT_OPTIONS)}
          {numberField('inactivityTimeout', 'Idle Timeout (sec)', { min: 5, max: 120 })}
        </div>
      </ConfigSection>

      {/* Content */}
      <ConfigSection id="content" title="Content" accentColor="#c2185b"
        description="Add media and write a caption for each — this is the browse sequence">
        <div className="flex items-center justify-between gap-3 mb-3">
          <p className="text-sm text-surface-500">
            Add media (image, video, PDF, TIFF) from the library or upload new, then caption each item.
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

                {/* First field — the file */}
                <div className="h-14 w-20 rounded-lg bg-surface-100 shrink-0 overflow-hidden flex items-center justify-center">
                  {c.type === 'image'
                    ? (isTiffUrl(c.url)
                        ? <TiffImage url={c.url} alt="" className="h-full w-full object-cover" maxSize={200} />
                        : <img src={c.url} alt="" loading="lazy" className="h-full w-full object-cover" />)
                    : c.type === 'video'
                      ? <video src={`${c.url}#t=0.1`} muted preload="metadata" className="h-full w-full object-cover" />
                      : isPdfUrl(c.url)
                        ? <span className="text-[10px] font-bold text-red-500">PDF</span>
                        : <TypeGlyph type={c.type} />}
                </div>

                {/* Name + second field — the caption */}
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
                    placeholder="Caption shown under this item on the display…"
                    className={INPUT_CLS}
                  />
                </div>

                {/* Remove */}
                <button type="button" onClick={() => removeItem(c.id)}
                  className="p-1.5 mt-1 text-surface-400 hover:text-red-500 transition-colors shrink-0" title="Remove" aria-label="Remove item">
                  <X className="h-4 w-4" />
                </button>
              </div>
            ))}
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
                <p className="text-xs text-surface-400 mt-1">Select media to add to the browse sequence</p>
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

      {/* Documents */}
      <ConfigSection id="documents" title="Documents" accentColor="#4f46e5"
        description="Optional: group images into multi-page documents. Each opens a splitscreen reader from the carousel.">
        <DocumentBuilder config={config} onChange={onChange} contentItems={contentItems} siteId={siteId} />
      </ConfigSection>

      {/* Media Types */}
      <ConfigSection id="media-types" title="Media Types" accentColor="#4f46e5"
        description="Enable or disable specific media type playback">
        <div className="space-y-3">
          {checkboxField('searchEnabled', 'Enable Search / Filter')}
          {checkboxField('audioEnabled', 'Enable Audio Playback')}
          {checkboxField('pdfEnabled', 'Enable PDF Viewing')}
          {checkboxField('videoEnabled', 'Enable Video Playback')}
          {note('Videos and audio will play through the selected audio output below.')}
        </div>
      </ConfigSection>

      {/* Appearance */}
      <ConfigSection id="appearance" title="Appearance" accentColor="#7c3aed"
        description="Background color and document auto-scroll">
        <div className="space-y-4">
          <div>
            <label className={LABEL_CLS}>Background Color</label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={(config.backgroundColor as string) || '#000000'}
                onChange={(e) => set('backgroundColor', e.target.value)}
                className="h-10 w-10 rounded-xl border border-surface-200 cursor-pointer p-0.5"
              />
              <input
                type="text"
                value={(config.backgroundColor as string) || '#000000'}
                onChange={(e) => set('backgroundColor', e.target.value)}
                className={`${INPUT_CLS} max-w-[140px] font-mono`}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="max-w-[280px]">
              {selectField('transition', 'Transition Between Items', TRANSITION_OPTIONS)}
            </div>
            <div className="max-w-[280px]">
              {numberField('transitionDuration', 'Transition (ms)', { min: 0, max: 3000 })}
            </div>
          </div>
          {note('Applies every time the main stage changes item — in the attract loop and when a visitor taps a thumbnail. Dissolve fades the outgoing item out, then fades the incoming one in. Set None for an instant cut.')}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="max-w-[280px]">
              {numberField('documentScrollSpeed', 'Document Auto-Scroll Speed (px/sec)', { min: 0, max: 300 })}
            </div>
            <div className="max-w-[280px]">
              {numberField('documentHomeTimeoutSec', 'Document Return-Home Timeout (sec)', { min: 5, max: 300 })}
            </div>
          </div>
          {note('PDFs and TIFF images preview in a tall scrollable view. They auto-scroll at the speed above (set 0 to disable) and visitors can also scroll manually by touch. The return-home timeout controls how long a document reader waits before returning to the carousel.')}
        </div>
      </ConfigSection>

      {/* Audio Output */}
      <ConfigSection id="audio" title="Audio Output" accentColor="#059669"
        description="For installations with monophone or speaker">
        <div className="space-y-4">
          {selectField('audioOutput', 'Audio Output', AUDIO_OUTPUT_OPTIONS)}
          {(config.audioOutput as string) === 'monophone' && (
            <>
              <div>
                <label className={LABEL_CLS}>Controller ID</label>
                <input type="text" value={(config.controllerId as string) || ''}
                  onChange={(e) => set('controllerId', e.target.value)}
                  placeholder="e.g. ESP32-001" className={INPUT_CLS} />
              </div>
              {note('Audio from videos and audio files will be routed to the monophone handset.')}
            </>
          )}
          {(config.audioOutput as string) === 'directional-speaker' &&
            note('Audio plays through overhead directional/shower speaker.')}
        </div>
      </ConfigSection>

      {/* Idle Screen */}
      <ConfigSection id="idle" title="Idle Screen" accentColor="#0891b2"
        description="Attract screen shown during inactivity">
        <IdleScreenToggle config={config} onChange={onChange} images={images} videos={videos} siteId={siteId} />
      </ConfigSection>

    </ConfigPageLayout>
  );
}
