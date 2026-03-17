import {
  useFieldHelpers, useConfigData, SlideshowTimeline, IdleScreenToggle,
  FIT_OPTIONS, TRANSITION_OPTIONS, LABEL_CLS, INPUT_CLS, SegmentedControl,
  ConfigSection, ConfigPageLayout, type ConfigPanelProps, type SectionDef,
} from './SharedConfigFields';

const DISPLAY_MODE_OPTIONS = [
  { value: 'carousel', label: 'Carousel' },
  { value: 'slideshow', label: 'Slideshow' },
];

const AUDIO_OUTPUT_OPTIONS = [
  { value: 'none', label: 'No Audio' },
  { value: 'monophone', label: 'Monophone' },
  { value: 'screen', label: 'Screen Speakers' },
  { value: 'directional-speaker', label: 'Directional Speaker' },
];

const CAPTION_POSITION_OPTIONS = [
  { value: 'bottom', label: 'Bottom' },
  { value: 'top', label: 'Top' },
  { value: 'overlay', label: 'Overlay' },
];

const SECTIONS: SectionDef[] = [
  { id: 'general', title: 'General', color: '#2563eb' },
  { id: 'timeline', title: 'Timeline', color: '#4f46e5' },
  { id: 'display', title: 'Display', color: '#7c3aed' },
  { id: 'captions', title: 'Captions', color: '#475569' },
  { id: 'audio', title: 'Audio', color: '#059669' },
  { id: 'idle', title: 'Idle Screen', color: '#0891b2' },
];

export function App03CarouselConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { numberField, selectField, checkboxField } = useFieldHelpers(config, onChange);
  const { contentItems, videos, images } = useConfigData(siteId);

  const set = (key: string, value: unknown) => onChange({ ...config, [key]: value });
  const isCarousel = (config.displayMode as string) !== 'slideshow';
  const displayMode = (config.displayMode as string) || 'carousel';

  return (
    <ConfigPageLayout sections={SECTIONS}>

      {/* General */}
      <ConfigSection id="general" title="General" accentColor="#2563eb"
        description="Display mode and default timing">
        <div className="space-y-4">
          <SegmentedControl
            label="Display Mode"
            value={displayMode}
            options={DISPLAY_MODE_OPTIONS}
            onChange={(v) => set('displayMode', v)}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {numberField('defaultDuration', 'Default Duration (sec)')}
            {selectField('transition', 'Default Transition', TRANSITION_OPTIONS)}
            {numberField('transitionDuration', 'Transition (ms)')}
          </div>
        </div>
      </ConfigSection>

      {/* Timeline */}
      <ConfigSection id="timeline" title="Timeline" accentColor="#4f46e5"
        description="Add and order media items">
        <SlideshowTimeline config={config} onChange={onChange} contentItems={contentItems} siteId={siteId} />
      </ConfigSection>

      {/* Display */}
      <ConfigSection id="display" title="Display" accentColor="#7c3aed"
        description="Fit, colors and carousel behavior">
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {selectField('fit', 'Fit', FIT_OPTIONS)}
            <div>
              <label className={LABEL_CLS}>Background Color</label>
              <div className="flex items-center gap-2">
                <input type="color" value={(config.backgroundColor as string) || '#000000'}
                  onChange={(e) => set('backgroundColor', e.target.value)}
                  className="h-10 w-10 rounded-xl border border-surface-200 cursor-pointer p-0.5" />
                <input type="text" value={(config.backgroundColor as string) || '#000000'}
                  onChange={(e) => set('backgroundColor', e.target.value)}
                  className={`${INPUT_CLS} max-w-[130px] font-mono`} />
              </div>
            </div>
          </div>
          {isCarousel && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {numberField('carouselHeight', 'Thumb Size (px)', { min: 60, max: 200 })}
              {numberField('carouselTimeout', 'Carousel Auto-Hide (sec)', { min: 1, max: 30 })}
              {numberField('inactivityTimeout', 'Resume Auto-Play (sec)', { min: 5, max: 120 })}
            </div>
          )}
          <div className="flex gap-6">
            {checkboxField('shuffle', 'Shuffle order')}
            {checkboxField('loop', 'Loop')}
          </div>
        </div>
      </ConfigSection>

      {/* Captions */}
      <ConfigSection id="captions" title="Captions" accentColor="#475569"
        description="Display captions or titles below media">
        <div className="space-y-4">
          {checkboxField('showCaptions', 'Show Captions / Titles')}
          {!!(config.showCaptions) && (
            <SegmentedControl
              label="Caption Position"
              value={(config.captionPosition as string) || 'bottom'}
              options={CAPTION_POSITION_OPTIONS}
              onChange={(v) => set('captionPosition', v)}
            />
          )}
        </div>
      </ConfigSection>

      {/* Audio */}
      <ConfigSection id="audio" title="Audio" accentColor="#059669"
        description="For installations with monophone or speaker">
        <div className="space-y-4">
          {selectField('audioOutput', 'Audio Output', AUDIO_OUTPUT_OPTIONS)}
          {(config.audioOutput as string) === 'monophone' && (
            <div>
              <label className={LABEL_CLS}>Controller ID</label>
              <input type="text" value={(config.controllerId as string) || ''}
                onChange={(e) => set('controllerId', e.target.value)}
                placeholder="e.g. ESP32-001" className={INPUT_CLS} />
            </div>
          )}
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
