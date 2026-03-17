import {
  useFieldHelpers, useConfigData, contentPicker, ExhibitionPicker, SlideshowTimeline, IdleScreenToggle,
  FIT_OPTIONS, LABEL_CLS, INPUT_CLS, SegmentedControl,
  ConfigSection, ConfigPageLayout, type ConfigPanelProps, type SectionDef,
} from './SharedConfigFields';


const TRIGGER_OPTIONS = [
  { value: 'hardware', label: 'Hardware' },
  { value: 'touch', label: 'Touch' },
  { value: 'both', label: 'Both' },
];

const CONTENT_TYPE_OPTIONS = [
  { value: 'video', label: 'Video' },
  { value: 'image', label: 'Image' },
  { value: 'slideshow', label: 'Slideshow' },
];

// ==========================================
// Proximity Trigger
// ==========================================

const PROX_SECTIONS: SectionDef[] = [
  { id: 'trigger', title: 'Trigger', color: '#d97706' },
  { id: 'content', title: 'Content', color: '#c2185b' },
  { id: 'display', title: 'Display', color: '#7c3aed' },
  { id: 'idle', title: 'Idle Screen', color: '#0891b2' },
];

export function ProximityConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { textField, numberField, note } = useFieldHelpers(config, onChange);
  const { videos, images } = useConfigData(siteId);

  const set = (key: string, value: unknown) => onChange({ ...config, [key]: value });
  const triggerMode = (config.triggerMode as string) || 'touch';
  const contentType = (config.contentType as string) || 'video';

  return (
    <ConfigPageLayout sections={PROX_SECTIONS}>

      {/* Trigger */}
      <ConfigSection id="trigger" title="Trigger Settings" accentColor="#d97706"
        description="How the content is activated">
        <div className="space-y-4">
          <SegmentedControl
            label="Trigger Mode"
            value={triggerMode}
            options={TRIGGER_OPTIONS}
            onChange={(v) => set('triggerMode', v)}
          />
          {triggerMode !== 'touch' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {textField('controllerId', 'Controller ID', { placeholder: 'e.g. ESP32-001' })}
              {numberField('activationDistance', 'Activation Distance (cm)', { min: 10, max: 500 })}
              {numberField('deactivationDelay', 'Deactivation Delay (ms)', { min: 500, max: 10000 })}
            </div>
          )}
          {triggerMode === 'touch' && note('Content will activate on screen tap — no hardware required.')}
        </div>
      </ConfigSection>

      {/* Content */}
      <ConfigSection id="content" title="Content" accentColor="#c2185b"
        description="Media shown when triggered">
        <div className="space-y-4">
          <SegmentedControl
            label="Content Type"
            value={contentType}
            options={CONTENT_TYPE_OPTIONS}
            onChange={(v) => set('contentType', v)}
          />
          {contentType === 'video' && contentPicker('videoUrl', 'Video', videos, 'Select a video...', config, onChange, siteId, 'video/*')}
          {contentType === 'image' && contentPicker('imageUrl', 'Image', images, 'Select an image...', config, onChange, siteId, 'image/*')}
          {contentType === 'slideshow' && note('Create a playlist via APP 03 or Touch Scroll, then reference the playlist ID.')}
        </div>
      </ConfigSection>

      {/* Display */}
      <ConfigSection id="display" title="Display" accentColor="#7c3aed"
        description="Fit mode and background color">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Reuse selectField via helpers */}
          <div>
            <label className={LABEL_CLS}>Fit</label>
            <select
              value={(config.fit as string) || 'cover'}
              onChange={(e) => set('fit', e.target.value)}
              className={INPUT_CLS}
            >
              {FIT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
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
      </ConfigSection>

      {/* Idle */}
      <ConfigSection id="idle" title="Idle Screen" accentColor="#0891b2"
        description="Shown before the trigger fires">
        <IdleScreenToggle config={config} onChange={onChange} images={images} videos={videos} siteId={siteId} />
      </ConfigSection>

    </ConfigPageLayout>
  );
}

// ==========================================
// Touch Scroll
// ==========================================

const SCROLL_SECTIONS: SectionDef[] = [
  { id: 'timeline', title: 'Timeline', color: '#4f46e5' },
  { id: 'display', title: 'Display', color: '#7c3aed' },
  { id: 'scroll', title: 'Scroll', color: '#2563eb' },
  { id: 'idle', title: 'Idle Screen', color: '#0891b2' },
];

export function TouchScrollConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { checkboxField, numberField } = useFieldHelpers(config, onChange);
  const { contentItems, images, videos } = useConfigData(siteId);

  const set = (key: string, value: unknown) => onChange({ ...config, [key]: value });

  return (
    <ConfigPageLayout sections={SCROLL_SECTIONS}>

      {/* Timeline */}
      <ConfigSection id="timeline" title="Timeline Content" accentColor="#4f46e5"
        description="Add and order scrollable media items">
        <SlideshowTimeline config={config} onChange={onChange} contentItems={contentItems} siteId={siteId} />
      </ConfigSection>

      {/* Display */}
      <ConfigSection id="display" title="Display" accentColor="#7c3aed"
        description="Fit mode and background color">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={LABEL_CLS}>Fit Mode</label>
            <select
              value={(config.fit as string) || 'contain'}
              onChange={(e) => set('fit', e.target.value)}
              className={INPUT_CLS}
            >
              {FIT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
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
      </ConfigSection>

      {/* Scroll Behavior */}
      <ConfigSection id="scroll" title="Scroll Behavior" accentColor="#2563eb"
        description="Auto-scroll and inactivity reset settings">
        <div className="space-y-4">
          {checkboxField('autoScroll', 'Auto Scroll')}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {!!config.autoScroll && numberField('autoScrollSpeed', 'Auto-Scroll Speed (px/sec)')}
            {numberField('inactivityTimeout', 'Inactivity Timeout (sec)')}
          </div>
          {checkboxField('resetToFirstFrame', 'Reset to first frame on inactivity')}
        </div>
      </ConfigSection>

      {/* Idle */}
      <ConfigSection id="idle" title="Idle Screen" accentColor="#0891b2"
        description="Attract screen shown when user stops scrolling">
        <IdleScreenToggle config={config} onChange={onChange} images={images} videos={videos} siteId={siteId} />
      </ConfigSection>

    </ConfigPageLayout>
  );
}

// ==========================================
// Multi-Screen
// ==========================================

const MULTI_SECTIONS: SectionDef[] = [
  { id: 'screen-setup', title: 'Screen Setup', color: '#4f46e5' },
  { id: 'content', title: 'Content', color: '#c2185b' },
  { id: 'display', title: 'Display', color: '#7c3aed' },
];

export function MultiScreenConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { numberField } = useFieldHelpers(config, onChange);
  const { exhibitions, videos, images } = useConfigData(siteId);

  const set = (key: string, value: unknown) => onChange({ ...config, [key]: value });
  const contentType = (config.contentType as string) || 'video';

  return (
    <ConfigPageLayout sections={MULTI_SECTIONS}>

      {/* Screen Setup */}
      <ConfigSection id="screen-setup" title="Screen Setup" accentColor="#4f46e5"
        description="Exhibition and screen index configuration">
        <div className="space-y-4">
          <ExhibitionPicker configKey="exhibitId" label="Exhibition" exhibitions={exhibitions} config={config} onChange={onChange} />
          <div className="grid grid-cols-2 gap-4">
            {numberField('screenIndex', 'Screen Index')}
            {numberField('totalScreens', 'Total Screens')}
          </div>
        </div>
      </ConfigSection>

      {/* Content */}
      <ConfigSection id="content" title="Content" accentColor="#c2185b"
        description="Media to display on this screen">
        <div className="space-y-4">
          <SegmentedControl
            label="Content Type"
            value={contentType}
            options={CONTENT_TYPE_OPTIONS}
            onChange={(v) => set('contentType', v)}
          />
          {contentType === 'video' && contentPicker('videoUrl', 'Video', videos, 'Select a video...', config, onChange, siteId, 'video/*')}
          {contentType === 'image' && contentPicker('imageUrl', 'Image', images, 'Select an image...', config, onChange, siteId, 'image/*')}
        </div>
      </ConfigSection>

      {/* Display */}
      <ConfigSection id="display" title="Display" accentColor="#7c3aed"
        description="Fit and background color">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={LABEL_CLS}>Fit</label>
            <select
              value={(config.fit as string) || 'cover'}
              onChange={(e) => set('fit', e.target.value)}
              className={INPUT_CLS}
            >
              {FIT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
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
      </ConfigSection>

    </ConfigPageLayout>
  );
}

// ==========================================
// Diagnostics
// ==========================================

export function DiagnosticsConfig() {
  return (
    <div className="bg-white rounded-2xl border border-surface-200 p-8 text-center" style={{ borderLeft: '3px solid #475569' }}>
      <div className="h-12 w-12 rounded-xl bg-slate-100 flex items-center justify-center mx-auto mb-4">
        <div className="h-3 w-3 rounded-full bg-slate-400" />
      </div>
      <h3 className="text-sm font-bold text-surface-900 mb-1">Diagnostics Mode</h3>
      <p className="text-sm text-surface-500">No additional configuration required.</p>
      <p className="text-xs text-surface-400 mt-1">This template runs device health monitoring automatically.</p>
    </div>
  );
}
