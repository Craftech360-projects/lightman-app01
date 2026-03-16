import { useFieldHelpers, useConfigData, SlideshowTimeline, IdleScreenToggle, FIT_OPTIONS, TRANSITION_OPTIONS, type ConfigPanelProps, LABEL_CLS, INPUT_CLS } from './SharedConfigFields';

const DISPLAY_MODE_OPTIONS = [
  { value: 'carousel', label: 'Carousel (interactive)' },
  { value: 'slideshow', label: 'Slideshow (auto-play only)' },
];

const AUDIO_OUTPUT_OPTIONS = [
  { value: 'none', label: 'No Audio' },
  { value: 'monophone', label: 'Monophone (audio via handset)' },
  { value: 'screen', label: 'Screen Speakers' },
  { value: 'directional-speaker', label: 'Directional / Shower Speaker' },
];

export function App03CarouselConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { numberField, selectField, checkboxField } = useFieldHelpers(config, onChange);
  const { contentItems, videos, images } = useConfigData(siteId);

  const set = (key: string, value: unknown) => onChange({ ...config, [key]: value });
  const isCarouselMode = (config.displayMode as string) !== 'slideshow';

  return (
    <div className="space-y-6">
      {/* ── Section: General Settings ── */}
      <div className="rounded-xl border border-surface-200 bg-surface-50/30 p-5">
        <h3 className="text-base font-bold text-surface-700 mb-4">General Settings</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {selectField('displayMode', 'Display Mode', DISPLAY_MODE_OPTIONS)}
          {numberField('defaultDuration', 'Default Duration (sec)')}
          {selectField('transition', 'Default Transition', TRANSITION_OPTIONS)}
          {numberField('transitionDuration', 'Transition (ms)')}
        </div>
      </div>

      {/* ── Section: Content ── */}
      <div className="rounded-xl border border-surface-200 bg-surface-50/30 p-5">
        <h3 className="text-base font-bold text-surface-700 mb-4">Content</h3>
        <div className="space-y-4">
          <SlideshowTimeline config={config} onChange={onChange} contentItems={contentItems} siteId={siteId} />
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
                placeholder="#000000"
              />
            </div>
          </div>
          {isCarouselMode && numberField('carouselHeight', 'Carousel Thumb Size (px)', { min: 60, max: 200 })}
        </div>
        {isCarouselMode && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
            {numberField('carouselTimeout', 'Carousel Auto-Hide (sec)', { min: 1, max: 30 })}
            {numberField('inactivityTimeout', 'Resume Auto-Play After (sec)', { min: 5, max: 120 })}
          </div>
        )}
        <div className="flex gap-4 mt-4">
          {checkboxField('shuffle', 'Shuffle')}
          {checkboxField('loop', 'Loop')}
        </div>
      </div>

      {/* ── Section: Captions ── */}
      <div className="rounded-xl border border-surface-200 bg-surface-50/30 p-5">
        <h3 className="text-base font-bold text-surface-700 mb-4">Captions</h3>
        <div className="space-y-4">
          {checkboxField('showCaptions', 'Show Captions / Titles')}
          {!!(config.showCaptions) && selectField('captionPosition', 'Caption Position', [
            { value: 'bottom', label: 'Bottom' },
            { value: 'top', label: 'Top' },
            { value: 'overlay', label: 'Overlay on Image' },
          ])}
        </div>
      </div>

      {/* ── Section: Audio ── */}
      <div className="rounded-xl border border-surface-200 bg-surface-50/30 p-5">
        <h3 className="text-base font-bold text-surface-700 mb-4">
          Audio <span className="font-normal text-surface-400">(for installations with monophone/speaker)</span>
        </h3>
        <div className="space-y-4">
          {selectField('audioOutput', 'Audio Output', AUDIO_OUTPUT_OPTIONS)}
          {(config.audioOutput as string) === 'monophone' && (
            <div className="max-w-lg">
              <label className={LABEL_CLS}>Controller ID</label>
              <input
                type="text"
                value={(config.controllerId as string) || ''}
                onChange={(e) => set('controllerId', e.target.value)}
                placeholder="e.g. ESP32-001"
                className={INPUT_CLS}
              />
            </div>
          )}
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
