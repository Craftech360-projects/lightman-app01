import {
  useConfigData, contentPicker, IdleScreenToggle, InputSourceConfig,
  LABEL_CLS, INPUT_CLS,
  ConfigSection, ConfigPageLayout, type ConfigPanelProps, type SectionDef,
} from './SharedConfigFields';
import { SearchableContentPicker } from '../SearchableContentPicker';

interface MultiTriggerVideo {
  id: string;
  signal: string;
  label?: string;
  videoUrl: string;
}

const SECTIONS: SectionDef[] = [
  { id: 'input', title: 'Input Source', color: '#d97706' },
  { id: 'videos', title: 'Videos & Signals', color: '#c2185b' },
  { id: 'idle', title: 'Idle Screen', color: '#0891b2' },
];

function genId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `v-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function Custom09MultiTriggerConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { images, videos: videoContent } = useConfigData(siteId);
  const set = (key: string, value: unknown) => onChange({ ...config, [key]: value });

  const inputSource = (config.inputSource as string) || 'osc';
  const videos: MultiTriggerVideo[] = Array.isArray(config.videos) ? (config.videos as MultiTriggerVideo[]) : [];

  const setVideos = (next: MultiTriggerVideo[]) => set('videos', next);

  const addVideo = () => {
    // Suggest the next sequential signal value
    const nextSignal = String(videos.length + 1);
    setVideos([...videos, { id: genId(), signal: nextSignal, label: '', videoUrl: '' }]);
  };

  const updateVideo = (index: number, field: keyof MultiTriggerVideo, value: string) => {
    setVideos(videos.map((v, i) => (i === index ? { ...v, [field]: value } : v)));
  };

  const removeVideo = (index: number) => {
    setVideos(videos.filter((_, i) => i !== index));
  };

  const moveVideo = (from: number, to: number) => {
    if (to < 0 || to >= videos.length) return;
    const next = [...videos];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    setVideos(next);
  };

  const signalHint = inputSource === 'com'
    ? 'Serial digit the controller sends (1–9)'
    : 'OSC value sent with the address (1, 2, 3…)';

  return (
    <ConfigPageLayout sections={SECTIONS}>

      {/* Input Source */}
      <ConfigSection id="input" title="Input Source" accentColor="#d97706"
        description="How this app receives trigger signals — via COM (serial) or OSC (Open Sound Control)">
        <div className="space-y-3">
          <InputSourceConfig config={config} onChange={onChange} />
          <p className="text-xs text-surface-500 bg-surface-50 border border-surface-100 rounded-lg px-3 py-2 leading-relaxed">
            {inputSource === 'osc'
              ? 'OSC mode: send to a single address (set above). The integer value selects the video — value 1 plays the video whose signal is "1", value 2 plays "2", and so on.'
              : 'COM mode: the controller sends a digit (1–9) over serial; that digit selects the matching video.'}
          </p>
        </div>
      </ConfigSection>

      {/* Videos & Signals */}
      <ConfigSection id="videos" title="Videos & Signals" accentColor="#c2185b"
        description="Map each signal to a video. A new signal interrupts the current video and switches immediately.">
        <div className="space-y-3">
          {videos.length === 0 && (
            <div className="px-4 py-8 text-center text-sm text-surface-400 border border-dashed border-surface-200 rounded-xl">
              No videos yet. Click &quot;Add Video&quot; to map your first signal.
            </div>
          )}

          {videos.map((v, idx) => (
            <div key={v.id || idx} className="flex items-start gap-3 p-3 rounded-xl border border-surface-200 bg-surface-50/60">
              <div className="flex flex-col gap-1 pt-1 shrink-0">
                <button type="button" onClick={() => moveVideo(idx, idx - 1)} disabled={idx === 0}
                  className="text-surface-400 hover:text-surface-600 disabled:opacity-30 text-xs leading-none" title="Move up">▲</button>
                <span className="text-xs text-surface-400 text-center">{idx + 1}</span>
                <button type="button" onClick={() => moveVideo(idx, idx + 1)} disabled={idx === videos.length - 1}
                  className="text-surface-400 hover:text-surface-600 disabled:opacity-30 text-xs leading-none" title="Move down">▼</button>
              </div>

              <div className="flex-1 min-w-0 space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className={LABEL_CLS}>Signal</label>
                    <input
                      type="text"
                      value={v.signal}
                      onChange={(e) => updateVideo(idx, 'signal', e.target.value)}
                      placeholder="e.g. 1"
                      className={`${INPUT_CLS} font-mono`}
                      title={signalHint}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className={LABEL_CLS}>Label (optional)</label>
                    <input
                      type="text"
                      value={v.label || ''}
                      onChange={(e) => updateVideo(idx, 'label', e.target.value)}
                      placeholder="Description"
                      className={INPUT_CLS}
                    />
                  </div>
                </div>
                <div>
                  <label className={LABEL_CLS}>Video</label>
                  <SearchableContentPicker
                    label=""
                    value={v.videoUrl || ''}
                    onChange={(url) => updateVideo(idx, 'videoUrl', url)}
                    items={videoContent}
                    placeholder="Select video..."
                  />
                </div>
              </div>

              <button type="button" onClick={() => removeVideo(idx)}
                className="p-1.5 mt-1 text-surface-400 hover:text-red-500 transition-colors shrink-0" title="Remove video">
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12" /></svg>
              </button>
            </div>
          ))}

          <button type="button" onClick={addVideo}
            className="h-9 px-4 rounded-xl border border-surface-300 text-sm font-medium text-surface-600 hover:bg-surface-50 inline-flex items-center gap-1.5">
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 5v14M5 12h14" /></svg>
            Add Video
          </button>

          {videos.length > 0 && (
            <p className="text-sm text-surface-400">{videos.length} video{videos.length === 1 ? '' : 's'} — {signalHint.toLowerCase()}</p>
          )}

          <div className="pt-2 border-t border-surface-100">
            {contentPicker('idleImageUrl', 'Idle Image', images, 'Select idle image...', config, onChange, siteId, 'image/*')}
          </div>
        </div>
      </ConfigSection>

      {/* Idle Screen */}
      <ConfigSection id="idle" title="Idle Screen" accentColor="#0891b2"
        description="Fallback attract screen when no idle image is set">
        <IdleScreenToggle config={config} onChange={onChange} images={images} videos={videoContent} siteId={siteId} />
      </ConfigSection>

    </ConfigPageLayout>
  );
}
