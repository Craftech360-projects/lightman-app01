import { useFieldHelpers, useConfigData, contentPicker, ExhibitionPicker, SlideshowTimeline, IdleScreenToggle, FIT_OPTIONS, LABEL_CLS, INPUT_CLS, type ConfigPanelProps } from './SharedConfigFields';

const TRIGGER_MODE_OPTIONS = [
  { value: 'hardware', label: 'Hardware Only (ESP32 / Sensor)' },
  { value: 'touch', label: 'Screen Touch (no hardware needed)' },
  { value: 'both', label: 'Both (hardware + touch fallback)' },
];

const CONTENT_TYPE_OPTIONS = [
  { value: 'video', label: 'Video' },
  { value: 'image', label: 'Image' },
  { value: 'slideshow', label: 'Slideshow' },
];

// ==========================================
// Proximity Trigger
// ==========================================

export function ProximityConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { textField, numberField, selectField, note } = useFieldHelpers(config, onChange);
  const { videos, images } = useConfigData(siteId);

  const set = (key: string, value: unknown) => onChange({ ...config, [key]: value });
  const triggerMode = (config.triggerMode as string) || 'touch';
  const contentType = (config.contentType as string) || 'video';

  return (
    <div className="space-y-6">
      {/* Trigger Settings */}
      <div className="rounded-xl border border-surface-200 bg-surface-50/30 p-5">
        <h3 className="text-base font-bold text-surface-700 mb-4">Trigger Settings</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {selectField('triggerMode', 'Trigger Mode', TRIGGER_MODE_OPTIONS)}
          {triggerMode !== 'touch' && textField('controllerId', 'Controller ID', { placeholder: 'e.g. ESP32-001' })}
          {triggerMode !== 'touch' && numberField('activationDistance', 'Activation Distance (cm)', { min: 10, max: 500 })}
          {triggerMode !== 'touch' && numberField('deactivationDelay', 'Deactivation Delay (ms)', { min: 500, max: 10000 })}
        </div>
        {triggerMode === 'touch' && <div className="mt-3">{note('Content will activate on screen tap — no hardware required.')}</div>}
      </div>

      {/* Content */}
      <div className="rounded-xl border border-surface-200 bg-surface-50/30 p-5">
        <h3 className="text-base font-bold text-surface-700 mb-4">Content</h3>
        <div className="space-y-4">
          {selectField('contentType', 'Content Type', CONTENT_TYPE_OPTIONS)}
          {contentType === 'video' && contentPicker('videoUrl', 'Video', videos, 'Select a video...', config, onChange, siteId, 'video/*')}
          {contentType === 'image' && contentPicker('imageUrl', 'Image', images, 'Select an image...', config, onChange, siteId, 'image/*')}
          {contentType === 'slideshow' && note('Create a playlist via the slideshow timeline in APP 03 or Touch Scroll, then reference the playlist ID.')}
        </div>
      </div>

      {/* Display */}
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
                className="h-10 w-12 rounded-lg border border-surface-300 cursor-pointer p-0.5"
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

      {/* Idle Screen */}
      <div className="rounded-xl border border-surface-200 bg-surface-50/30 p-5">
        <IdleScreenToggle config={config} onChange={onChange} images={images} videos={videos} siteId={siteId} />
      </div>
    </div>
  );
}

// ==========================================
// Touch Scroll
// ==========================================

export function TouchScrollConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { checkboxField, numberField, selectField } = useFieldHelpers(config, onChange);
  const { contentItems, images, videos } = useConfigData(siteId);

  return (
    <div className="space-y-6">
      {/* Timeline */}
      <div className="rounded-xl border border-surface-200 bg-surface-50/30 p-5">
        <h3 className="text-base font-bold text-surface-700 mb-4">Timeline Content</h3>
        <SlideshowTimeline config={config} onChange={onChange} contentItems={contentItems} siteId={siteId} />
      </div>

      {/* Display */}
      <div className="rounded-xl border border-surface-200 bg-surface-50/30 p-5">
        <h3 className="text-base font-bold text-surface-700 mb-4">Display</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {selectField('fit', 'Fit Mode', FIT_OPTIONS)}
          <div>
            <label className={LABEL_CLS}>Background Color</label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={(config.backgroundColor as string) || '#000000'}
                onChange={(e) => onChange({ ...config, backgroundColor: e.target.value })}
                className="h-10 w-12 rounded-lg border border-surface-300 cursor-pointer p-0.5"
              />
              <input
                type="text"
                value={(config.backgroundColor as string) || '#000000'}
                onChange={(e) => onChange({ ...config, backgroundColor: e.target.value })}
                className={`${INPUT_CLS} max-w-[120px] font-mono`}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Scroll Behavior */}
      <div className="rounded-xl border border-surface-200 bg-surface-50/30 p-5">
        <h3 className="text-base font-bold text-surface-700 mb-4">Scroll Behavior</h3>
        <div className="space-y-4">
          {checkboxField('autoScroll', 'Auto Scroll')}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {!!config.autoScroll && numberField('autoScrollSpeed', 'Auto-Scroll Speed (px/sec)')}
            {numberField('inactivityTimeout', 'Inactivity Timeout (sec)')}
          </div>
          {checkboxField('resetToFirstFrame', 'Reset to first frame on inactivity')}
        </div>
      </div>

      {/* Idle Screen */}
      <div className="rounded-xl border border-surface-200 bg-surface-50/30 p-5">
        <IdleScreenToggle config={config} onChange={onChange} images={images} videos={videos} siteId={siteId} />
      </div>
    </div>
  );
}

// ==========================================
// Multi-Screen
// ==========================================

export function MultiScreenConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { numberField, selectField } = useFieldHelpers(config, onChange);
  const { exhibitions, videos, images } = useConfigData(siteId);

  const set = (key: string, value: unknown) => onChange({ ...config, [key]: value });
  const contentType = (config.contentType as string) || 'video';

  return (
    <div className="space-y-6">
      {/* Screen Setup */}
      <div className="rounded-xl border border-surface-200 bg-surface-50/30 p-5">
        <h3 className="text-base font-bold text-surface-700 mb-4">Screen Setup</h3>
        <div className="space-y-4">
          <ExhibitionPicker configKey="exhibitId" label="Exhibition" exhibitions={exhibitions} config={config} onChange={onChange} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {numberField('screenIndex', 'Screen Index')}
            {numberField('totalScreens', 'Total Screens')}
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="rounded-xl border border-surface-200 bg-surface-50/30 p-5">
        <h3 className="text-base font-bold text-surface-700 mb-4">Content</h3>
        <div className="space-y-4">
          {selectField('contentType', 'Content Type', CONTENT_TYPE_OPTIONS)}
          {contentType === 'video' && contentPicker('videoUrl', 'Video', videos, 'Select a video...', config, onChange, siteId, 'video/*')}
          {contentType === 'image' && contentPicker('imageUrl', 'Image', images, 'Select an image...', config, onChange, siteId, 'image/*')}
        </div>
      </div>

      {/* Display */}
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
                className="h-10 w-12 rounded-lg border border-surface-300 cursor-pointer p-0.5"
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
    </div>
  );
}

// ==========================================
// Diagnostics
// ==========================================

export function DiagnosticsConfig() {
  return (
    <div className="rounded-xl border border-surface-200 bg-surface-50/30 p-6 text-center">
      <p className="text-base text-surface-500">Diagnostics mode — no additional configuration required.</p>
      <p className="text-sm text-surface-400 mt-1">This template runs device health monitoring automatically.</p>
    </div>
  );
}
