import { useFieldHelpers, useConfigData, contentPicker, IdleScreenToggle, FIT_OPTIONS, LABEL_CLS, INPUT_CLS, type ConfigPanelProps } from './SharedConfigFields';

export function App04MediaLoopConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { numberField, selectField, checkboxField } = useFieldHelpers(config, onChange);
  const { contentItems, videos, images } = useConfigData(siteId);
  const set = (key: string, value: unknown) => onChange({ ...config, [key]: value });
  const mode = (config.mode as string) || 'video-loop';

  return (
    <div className="space-y-3">
      {selectField('mode', 'Mode', [
        { value: 'video-loop', label: 'Video Loop' },
        { value: 'slideshow', label: 'Slideshow Deck' },
        { value: 'audio', label: 'Audio Only' },
      ])}
      {contentPicker('videoUrl', mode === 'audio' ? 'Audio File' : 'Video / Audio', mode === 'audio' ? contentItems : videos, 'Select media...', config, onChange, siteId)}
      <div className="grid grid-cols-2 gap-3 max-w-lg">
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
              className={`${INPUT_CLS} max-w-[100px] font-mono`}
            />
          </div>
        </div>
      </div>
      <div>
        {checkboxField('muted', 'Muted')}
        {!config.muted && (
          <div className="mt-2 max-w-[160px]">
            {numberField('volume', 'Volume (0-100)', { min: 0, max: 100 })}
          </div>
        )}
      </div>
      {selectField('fadeType', 'Fade Type', [
        { value: 'fade-black', label: 'Fade to Black' },
        { value: 'dissolve', label: 'Dissolve' },
        { value: 'matched-frame', label: 'Matched First/Last Frame' },
      ])}
      <div className="grid grid-cols-2 gap-3 max-w-lg">
        {numberField('pauseDuration', 'Pause Between Loops (sec)', { min: 0, max: 30 })}
        {mode === 'slideshow' && numberField('slideInterval', 'Slide Interval (sec)', { min: 1, max: 60 })}
      </div>
      {selectField('audioOutput', 'Audio Output', [
        { value: 'screen', label: 'Screen Speakers' },
        { value: 'directional-speaker', label: 'Directional / Shower Speaker' },
        { value: 'muted', label: 'Muted (no audio)' },
      ])}

      {/* Subtitles */}
      <div className="space-y-2">
        <h3 className="text-xs font-semibold text-surface-600 uppercase tracking-wider border-b border-surface-200 pb-1">Subtitles</h3>
        {checkboxField('subtitlesEnabled', 'Enable Subtitles')}
        {!!(config.subtitlesEnabled) && contentPicker('subtitlesUrl', 'Subtitles File (VTT/SRT)', contentItems, 'Select subtitles file...', config, onChange, siteId)}
      </div>
      <IdleScreenToggle config={config} onChange={onChange} images={images} videos={videos} siteId={siteId} />
    </div>
  );
}
