import { useEffect, useRef } from 'react';
import {
  useFieldHelpers, useConfigData, ContentMultiSelect, ContentMultiUpload, IdleScreenToggle,
  LABEL_CLS, INPUT_CLS, ConfigSection, ConfigPageLayout, type ConfigPanelProps, type SectionDef,
} from './SharedConfigFields';

const LAYOUT_OPTIONS = [
  { value: 'grid', label: 'Grid' },
  { value: 'list', label: 'List' },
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
      const ids = playlistDetail.items.map((item) => item.contentId);
      const caps: Record<string, string> = {};
      playlistDetail.items.forEach((item) => {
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

  // Newly uploaded files are auto-added to the selection so they can be captioned.
  const handleUploaded = (ids: string[]) => {
    const merged = [...selectedIds, ...ids.filter((id) => !selectedIds.includes(id))];
    onChange({ ...config, _selectedContentIds: merged });
  };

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
        description="Upload or select the media items available for browsing">
        <div className="flex items-center justify-between mb-3 gap-3">
          <span className="text-sm text-surface-500">
            Upload new media (image, video, PDF, TIFF) or pick from the library — then add a caption below.
          </span>
          <ContentMultiUpload
            siteId={siteId}
            appName={config._appName as string | undefined}
            onUploaded={handleUploaded}
          />
        </div>
        <ContentMultiSelect label="Content" contentItems={contentItems} config={config} onChange={onChange} />

        {selectedContent.length > 0 && (
          <div className="mt-5 pt-4 border-t border-surface-100">
            <label className={LABEL_CLS}>Captions</label>
            <p className="text-xs text-surface-400 mb-3 -mt-1">
              Shown under each item on the display. Leave blank to show no caption.
            </p>
            <div className="space-y-2">
              {selectedContent.map((c) => (
                <div key={c.id} className="flex items-center gap-3">
                  <span className="text-sm text-surface-600 w-40 shrink-0 truncate" title={c.name}>
                    {c.name}
                  </span>
                  <input
                    type="text"
                    value={captions[c.id] || ''}
                    onChange={(e) => setCaption(c.id, e.target.value)}
                    placeholder="Caption…"
                    className={INPUT_CLS}
                  />
                </div>
              ))}
            </div>
          </div>
        )}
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
          <div className="max-w-[280px]">
            {numberField('documentScrollSpeed', 'Document Auto-Scroll Speed (px/sec)', { min: 0, max: 300 })}
          </div>
          {note('PDFs and TIFF images preview in a tall scrollable view. They auto-scroll at the speed above (set 0 to disable) and visitors can also scroll manually by touch.')}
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
