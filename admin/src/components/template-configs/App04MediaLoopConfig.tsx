import { useFieldHelpers, useConfigData, contentPicker, IdleScreenToggle, FIT_OPTIONS, LABEL_CLS, INPUT_CLS, type ConfigPanelProps } from './SharedConfigFields';

export function App04MediaLoopConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { numberField, selectField, checkboxField } = useFieldHelpers(config, onChange);
  const { contentItems, videos, images } = useConfigData(siteId);
  const set = (key: string, value: unknown) => onChange({ ...config, [key]: value });
  const mode = (config.mode as string) || 'video-loop';

  return (
    <div className="space-y-6">
      {/* ── Section: General Settings ── */}
      <div className="rounded-xl border border-surface-200 bg-surface-50/30 p-5">
        <h3 className="text-base font-bold text-surface-700 mb-4">General Settings</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {selectField('mode', 'Mode', [
            { value: 'video-loop', label: 'Video Loop' },
            { value: 'slideshow', label: 'Slideshow Deck' },
            { value: 'audio', label: 'Audio Only' },
          ])}
          {selectField('audioOutput', 'Audio Output', [
            { value: 'screen', label: 'Screen Speakers' },
            { value: 'directional-speaker', label: 'Directional / Shower Speaker' },
            { value: 'muted', label: 'Muted (no audio)' },
          ])}
        </div>
      </div>

      {/* ── Section: Content ── */}
      <div className="rounded-xl border border-surface-200 bg-surface-50/30 p-5">
        <h3 className="text-base font-bold text-surface-700 mb-4">Content</h3>
        <div className="space-y-4">
          {contentPicker('videoUrl', mode === 'audio' ? 'Audio File' : 'Video / Audio', mode === 'audio' ? contentItems : videos, 'Select media...', config, onChange, siteId)}
        </div>
      </div>

      {/* ── Section: Display ── */}
      <div className="rounded-xl border border-surface-200 bg-surface-50/30 p-5">
        <h3 className="text-base font-bold text-surface-700 mb-4">Display</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {selectField('fit', 'Fit', FIT_OPTIONS)}
          <div>
            <label className={LABEL_CLS}>Background Color</label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={(config.backgroundColor as string) || '#000000'}
                onChange={(e) => set('backgroundColor', e.target.value)}
                className="h-8 w-10 rounded border border-surface-300 cursor-pointer p-0.5"
              />
              <input
                type="text"
                value={(config.backgroundColor as string) || '#000000'}
                onChange={(e) => set('backgroundColor', e.target.value)}
                className={`${INPUT_CLS} max-w-[120px] font-mono`}
              />
            </div>
          </div>
        </div>
      </div>

      {/* ── Section: Playback ── */}
      <div className="rounded-xl border border-surface-200 bg-surface-50/30 p-5">
        <h3 className="text-base font-bold text-surface-700 mb-4">Playback</h3>
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {selectField('fadeType', 'Fade Type', [
              { value: 'fade-black', label: 'Fade to Black' },
              { value: 'dissolve', label: 'Dissolve' },
              { value: 'matched-frame', label: 'Matched First/Last Frame' },
            ])}
            {numberField('pauseDuration', 'Pause Between Loops (sec)', { min: 0, max: 30 })}
            {mode === 'slideshow' && numberField('slideInterval', 'Slide Interval (sec)', { min: 1, max: 60 })}
          </div>
          <div>
            {checkboxField('muted', 'Muted')}
            {!config.muted && (
              <div className="mt-2 max-w-[160px]">
                {numberField('volume', 'Volume (0-100)', { min: 0, max: 100 })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── Section: Subtitles ── */}
      <div className="rounded-xl border border-surface-200 bg-surface-50/30 p-5">
        <h3 className="text-base font-bold text-surface-700 mb-4">Subtitles</h3>
        <div className="space-y-4">
          {checkboxField('subtitlesEnabled', 'Enable Subtitles')}
          {!!(config.subtitlesEnabled) && contentPicker('subtitlesUrl', 'Subtitles File (VTT/SRT)', contentItems, 'Select subtitles file...', config, onChange, siteId)}
        </div>
      </div>

      {/* ── Section: Idle Screen ── */}
      <div className="rounded-xl border border-surface-200 bg-surface-50/30 p-5">
        <h3 className="text-base font-bold text-surface-700 mb-4">Idle Screen</h3>
        <IdleScreenToggle config={config} onChange={onChange} images={images} videos={videos} siteId={siteId} />
      </div>
    </div>
  );
}
