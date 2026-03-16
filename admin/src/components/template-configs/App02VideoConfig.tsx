import { useFieldHelpers, useConfigData, contentPicker, FIT_OPTIONS, LABEL_CLS, INPUT_CLS, type ConfigPanelProps } from './SharedConfigFields';

const TRIGGER_MODE_OPTIONS = [
  { value: 'hardware', label: 'Hardware Only (ESP32 / Sensor)' },
  { value: 'touch', label: 'Screen Touch (no hardware needed)' },
  { value: 'both', label: 'Both (hardware + touch fallback)' },
];

const IDLE_TYPE_OPTIONS = [
  { value: 'image', label: 'Still Image / Poster Frame' },
  { value: 'video', label: 'Looping Video' },
];

const AUDIO_OUTPUT_OPTIONS = [
  { value: 'monophone', label: 'Monophone (audio via handset)' },
  { value: 'screen', label: 'Screen Speakers' },
  { value: 'directional-speaker', label: 'Directional / Shower Speaker' },
  { value: 'muted', label: 'Muted (no audio)' },
];

export function App02VideoConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { textField, numberField, selectField, note } = useFieldHelpers(config, onChange);
  const { videos, images } = useConfigData(siteId);

  const set = (key: string, value: unknown) => onChange({ ...config, [key]: value });
  const triggerMode = (config.triggerMode as string) || 'touch';
  const idleType = (config.idleType as string) || 'image';

  return (
    <div className="space-y-6">
      {/* ── Section: Trigger ── */}
      <div className="rounded-xl border border-surface-200 bg-surface-50/30 p-5">
        <h3 className="text-base font-bold text-surface-700 mb-4">Trigger</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {selectField('triggerMode', 'Trigger Mode', TRIGGER_MODE_OPTIONS)}
          {triggerMode !== 'touch' && textField('controllerId', 'Hardware Controller ID', { placeholder: 'e.g. ESP32-001' })}
          {numberField('delay', 'Startup Delay (sec)', { min: 0, max: 10 })}
        </div>
        {triggerMode === 'touch' && note('Video will play on screen tap — no hardware required.')}
      </div>

      {/* ── Section: Idle Content (BEFORE touch/trigger) ── */}
      <div className="rounded-xl border border-surface-200 bg-surface-50/30 p-5">
        <h3 className="text-base font-bold text-surface-700 mb-4">
          Idle Content <span className="font-normal text-surface-400">(shown before touch/trigger)</span>
        </h3>
        <div className="space-y-4">
          {selectField('idleType', 'Idle Content Type', IDLE_TYPE_OPTIONS)}
          {idleType === 'image'
            ? contentPicker('idleImageUrl', 'Idle Image / Poster Frame', images, 'Select poster image...', config, onChange, siteId, 'image/*')
            : contentPicker('idleVideoUrl', 'Idle Video (loops)', videos, 'Select idle video...', config, onChange, siteId, 'video/*')
          }
          {idleType === 'image' && note('Tip: Use the first frame of the video as the poster for a seamless transition.')}
          {idleType === 'video' && note('This video loops continuously until the user triggers the main video.')}
        </div>
      </div>

      {/* ── Section: Idle Text Overlay ── */}
      <div className="rounded-xl border border-surface-200 bg-surface-50/30 p-5">
        <h3 className="text-base font-bold text-surface-700 mb-4">
          Idle Text Overlay <span className="font-normal text-surface-400">(optional title/text on idle frame)</span>
        </h3>
        <div className="space-y-4">
          {textField('titleText', 'Title / Text Overlay', { placeholder: 'e.g. Chairman\'s Welcome Note' })}
          {note('Text displayed on the idle image/video. Leave blank for no overlay.')}
        </div>
      </div>

      {/* ── Section: Active Content (AFTER touch/trigger) ── */}
      <div className="rounded-xl border border-surface-200 bg-surface-50/30 p-5">
        <h3 className="text-base font-bold text-surface-700 mb-4">
          Active Content <span className="font-normal text-surface-400">(plays after touch/trigger)</span>
        </h3>
        <div className="space-y-4">
          {contentPicker('videoUrl', 'Main Video', videos, 'Select main video...', config, onChange, siteId, 'video/*')}
        </div>
      </div>

      {/* ── Section: Audio Output ── */}
      <div className="rounded-xl border border-surface-200 bg-surface-50/30 p-5">
        <h3 className="text-base font-bold text-surface-700 mb-4">Audio Output</h3>
        <div className="space-y-4">
          {selectField('audioOutput', 'Audio Output', AUDIO_OUTPUT_OPTIONS)}
          {(config.audioOutput as string) === 'monophone' && note('Audio will play through the connected monophone handset.')}
          {(config.audioOutput as string) === 'directional-speaker' && note('Audio will play through overhead directional/shower speaker.')}
          {(config.audioOutput as string) === 'muted' && note('Video plays silently — use for video-only displays.')}
        </div>
      </div>

      {/* ── Section: Transition & Display ── */}
      <div className="rounded-xl border border-surface-200 bg-surface-50/30 p-5">
        <h3 className="text-base font-bold text-surface-700 mb-4">Transition & Display</h3>
        <div className="space-y-4">
          {selectField('transition', 'Transition Style', [
            { value: 'fade-color', label: 'Fade through Color / Exposure' },
            { value: 'fade-black', label: 'Fade to Black' },
            { value: 'dissolve', label: 'Dissolve' },
          ])}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {numberField('transitionDuration', 'Transition Duration (ms)', { min: 100, max: 3000 })}
            {numberField('fadeOutDuration', 'Fade Out Duration (ms)', { min: 0, max: 5000 })}
          </div>
          {note('Fade Out: how long the video dissolves to black after playback ends before returning to idle.')}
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
          </div>
        </div>
      </div>

      {/* ── Section: Reset / Cooldown ── */}
      <div className="rounded-xl border border-surface-200 bg-surface-50/30 p-5">
        <h3 className="text-base font-bold text-surface-700 mb-4">Reset & Cooldown</h3>
        <div className="space-y-4">
          {numberField('resetDelay', 'Reset Delay (sec)', { min: 0, max: 60 })}
          {note('Time to wait after video ends before accepting the next trigger. Prevents immediate re-trigger.')}
        </div>
      </div>
    </div>
  );
}
