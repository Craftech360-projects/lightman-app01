import { useFieldHelpers, useConfigData, contentPicker, IdleScreenToggle, FIT_OPTIONS, type ConfigPanelProps } from './SharedConfigFields';

export function App04MediaLoopConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { numberField, selectField, checkboxField } = useFieldHelpers(config, onChange);
  const { contentItems, videos, images } = useConfigData(siteId);

  return (
    <div className="space-y-3">
      {selectField('mode', 'Mode', [
        { value: 'video-loop', label: 'Video Loop' },
        { value: 'slideshow', label: 'Slideshow Deck' },
        { value: 'audio', label: 'Audio Only' },
      ])}
      {contentPicker('videoUrl', 'Video / Audio', contentItems, 'Select media...', config, onChange, siteId)}
      <div className="grid grid-cols-2 gap-3 max-w-sm">
        {selectField('fit', 'Fit', FIT_OPTIONS)}
        <div>
          {checkboxField('muted', 'Muted')}
          {!config.muted && (
            <div className="mt-2">
              {numberField('volume', 'Volume (0-100)', { min: 0, max: 100 })}
            </div>
          )}
        </div>
      </div>
      {selectField('fadeType', 'Fade Type', [
        { value: 'fade-black', label: 'Fade to Black' },
        { value: 'dissolve', label: 'Dissolve' },
        { value: 'matched-frame', label: 'Matched First/Last Frame' },
      ])}
      <div className="grid grid-cols-2 gap-3 max-w-sm">
        {numberField('pauseDuration', 'Pause Between Loops (sec)', { min: 0, max: 30 })}
        {numberField('slideInterval', 'Slide Interval (sec)', { min: 1, max: 60 })}
      </div>
      {selectField('audioOutput', 'Audio Output', [
        { value: 'screen', label: 'Screen Speakers' },
        { value: 'directional-speaker', label: 'Directional Speaker' },
      ])}
      <IdleScreenToggle config={config} onChange={onChange} images={images} videos={videos} siteId={siteId} />
    </div>
  );
}
