import {
  useConfigData, contentPicker, MediaField, IdleScreenToggle, InputSourceConfig, SegmentedControl,
  LABEL_CLS, INPUT_CLS,
  ConfigSection, ConfigPageLayout, type ConfigPanelProps, type SectionDef,
} from './SharedConfigFields';
import { IdleContentConfig } from './IdleContentConfig';

interface MultiTriggerVideo {
  id: string;
  signal: string;
  label?: string;
  videoUrl: string;
}

interface MultiTriggerMaster {
  enabled?: boolean;
  startSignal?: string;
  stopSignal?: string;
  inputSource?: 'com' | 'osc';
  oscAddress?: string;
  oscPort?: number;
  oscHost?: string;
}

const SECTIONS: SectionDef[] = [
  { id: 'input', title: 'Input Source', color: '#d97706' },
  { id: 'master', title: 'Start / Hang Control', color: '#7c3aed' },
  { id: 'videos', title: 'Videos & Signals', color: '#c2185b' },
  { id: 'idle-content', title: 'Idle Content', color: '#0d9488' },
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

  const master: MultiTriggerMaster = (config.masterTrigger as MultiTriggerMaster) || {};
  const setMaster = (patch: Partial<MultiTriggerMaster>) => set('masterTrigger', { ...master, ...patch });
  const masterSource = master.inputSource || inputSource;
  const masterNeedsOwnOsc = masterSource === 'osc' && inputSource !== 'osc';
  const mixedChannels = !!master.enabled && masterSource !== inputSource;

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
    ? 'Serial digit the controller sends (0–9)'
    : 'OSC value sent with the address (1, 2, 3…)';

  const zeroMapped = videos.some((v) => String(v.signal ?? '').trim() === '0');

  const rawRepeatWindow = Number(config.repeatWindowMs);
  const repeatWindow = Number.isFinite(rawRepeatWindow) && rawRepeatWindow >= 0 ? Math.min(rawRepeatWindow, 10000) : 400;

  const rawReadyDelay = Number(config.readyMediaDelaySec);
  const readyDelay = Number.isFinite(rawReadyDelay) && rawReadyDelay > 0 ? Math.min(rawReadyDelay, 30) : 0;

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
              : 'COM mode: the controller sends a digit (0–9) over serial; that digit selects the matching video.'}
          </p>
          <p className="text-xs text-surface-500 bg-surface-50 border border-surface-100 rounded-lg px-3 py-2 leading-relaxed">
            {zeroMapped
              ? 'Signal 0 is mapped to a video below, so it plays instead of stopping. Use the Hang signal to return to idle.'
              : 'Signal 0 stops the current video and returns to idle — sensors and relays send 0 on release. Map a video to signal 0 below if you need it to play something instead.'}
            <span className="block mt-1">
              Sending a signal again replays its video from the beginning, even while that video is still playing — see
              the repeat window below.
            </span>
          </p>

          <div>
            <label className={LABEL_CLS}>Repeat window (ms)</label>
            <input
              type="number"
              value={config.repeatWindowMs === undefined || config.repeatWindowMs === null ? '' : (config.repeatWindowMs as number)}
              onChange={(e) => set('repeatWindowMs', e.target.value === '' ? undefined : Number(e.target.value))}
              placeholder="400"
              min={0}
              max={10000}
              step={50}
              className={`${INPUT_CLS} max-w-[220px]`}
              title="How long the same signal counts as one activation still being held instead of a new press"
            />
            <p className="mt-1.5 text-xs text-surface-400 leading-relaxed">
              The same signal arriving again within{' '}
              <span className="font-medium text-surface-600">{repeatWindow}ms</span> is treated as one activation still
              being held, and is ignored. After that gap it counts as a new press and restarts the video from the
              beginning — including the video already on screen.
              <span className="block mt-1">
                Leave it at 400 for push buttons. Raise it if the hardware streams its value continuously while a
                visitor is present (a sensor or latching relay) and you see the video stuck at the start — 3000 is a
                safe value for those.
              </span>
            </p>
          </div>
        </div>
      </ConfigSection>

      {/* Start / Hang Control */}
      <ConfigSection id="master" title="Start / Hang Control" accentColor="#7c3aed"
        description="Optional master gate — a start signal arms the app, a hang signal stops it. Both arrive on the same input source as the videos.">
        <div className="space-y-3">
          <label className="flex items-center gap-3 cursor-pointer group">
            <div className={`h-5 w-5 rounded-md border-2 flex items-center justify-center shrink-0 transition-all ${master.enabled ? 'bg-primary-600 border-primary-600' : 'border-surface-300 group-hover:border-primary-400'}`}>
              <input
                type="checkbox"
                checked={!!master.enabled}
                onChange={(e) => setMaster({ enabled: e.target.checked })}
                className="sr-only"
              />
              {master.enabled && (
                <svg className="h-3 w-3 text-white" viewBox="0 0 12 12" fill="none">
                  <path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </div>
            <span className="text-sm font-semibold text-surface-700 group-hover:text-surface-900 transition-colors">Require a start signal (gated mode)</span>
          </label>

          {master.enabled && (
            <>
              <SegmentedControl
                label="Start / Hang Input"
                value={masterSource}
                options={[{ value: 'com', label: 'COM (Serial)' }, { value: 'osc', label: 'OSC' }]}
                onChange={(v) => setMaster({ inputSource: v as 'com' | 'osc' })}
              />

              {masterNeedsOwnOsc && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className={LABEL_CLS}>OSC Address</label>
                    <input
                      type="text"
                      value={master.oscAddress || ''}
                      onChange={(e) => setMaster({ oscAddress: e.target.value })}
                      placeholder="e.g. /start"
                      className={`${INPUT_CLS} font-mono`}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>OSC Port (UDP)</label>
                    <input
                      type="number"
                      value={master.oscPort ?? ''}
                      onChange={(e) => setMaster({ oscPort: e.target.value === '' ? undefined : Number(e.target.value) })}
                      placeholder="e.g. 9100"
                      min={1}
                      max={65535}
                      className={`${INPUT_CLS} max-w-[220px]`}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>Listen Host</label>
                    <input
                      type="text"
                      value={master.oscHost || ''}
                      onChange={(e) => setMaster({ oscHost: e.target.value })}
                      placeholder="0.0.0.0 (all interfaces)"
                      className={`${INPUT_CLS} font-mono`}
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={LABEL_CLS}>Start Signal</label>
                  <input
                    type="text"
                    value={master.startSignal || ''}
                    onChange={(e) => setMaster({ startSignal: e.target.value })}
                    placeholder="e.g. 10"
                    className={`${INPUT_CLS} font-mono`}
                    title="Signal value that arms the app and lets videos play"
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>Hang (Stop) Signal</label>
                  <input
                    type="text"
                    value={master.stopSignal || ''}
                    onChange={(e) => setMaster({ stopSignal: e.target.value })}
                    placeholder="e.g. 11"
                    className={`${INPUT_CLS} font-mono`}
                    title="Signal value that stops the current video and disarms the app"
                  />
                </div>
              </div>
              <p className="text-xs text-surface-500 bg-surface-50 border border-surface-100 rounded-lg px-3 py-2 leading-relaxed">
                When gated, videos stay off until the <span className="font-mono">Start</span> signal arrives. The{' '}
                <span className="font-mono">Hang</span> signal immediately stops the playing video, returns to idle, and
                ignores video triggers until the next start.
                {mixedChannels ? (
                  <span className="block mt-1">
                    Start/Hang use <span className="font-mono uppercase">{masterSource}</span> while videos use{' '}
                    <span className="font-mono uppercase">{inputSource}</span> — they&apos;re routed by channel, so the start/hang values can overlap with video signals.
                  </span>
                ) : (
                  <span className="block mt-1">Same channel as videos — use values that aren&apos;t assigned to any video below.</span>
                )}
                {!String(master.startSignal || '').trim() && (
                  <span className="block mt-1 text-amber-600 font-medium">Set a start signal — until then gating stays off and videos play normally.</span>
                )}
              </p>

              <div className="pt-2 border-t border-surface-100">
                {contentPicker('readyMediaUrl', 'Default media after start', [...images, ...videoContent], 'Select an image or video shown until a trigger...', config, onChange, siteId, 'image/*,video/*')}
                <p className="mt-1.5 text-xs text-surface-400 leading-relaxed">
                  Shown right after the start signal. Video loops (restarts on each start); image stays. If left empty, the idle screen is shown instead.
                  {videos.length === 0 && (
                    <span className="block mt-1 text-surface-500">No trigger videos added below — the app runs in <span className="font-medium">pick &amp; hang</span> mode: start plays this media, hang returns to idle.</span>
                  )}
                </p>

                <div className="mt-3">
                  <label className={LABEL_CLS}>Handset-to-ear delay (seconds)</label>
                  <input
                    type="number"
                    value={config.readyMediaDelaySec === undefined || config.readyMediaDelaySec === null ? '' : (config.readyMediaDelaySec as number)}
                    onChange={(e) => set('readyMediaDelaySec', e.target.value === '' ? undefined : Number(e.target.value))}
                    placeholder="0"
                    min={0}
                    max={30}
                    step={0.5}
                    className={`${INPUT_CLS} max-w-[220px]`}
                    title="Seconds to wait after the start signal before the default media begins"
                  />
                  <p className="mt-1.5 text-xs text-surface-400 leading-relaxed">
                    {readyDelay > 0 ? (
                      <>
                        After a start signal the idle screen holds for <span className="font-medium text-surface-600">{readyDelay}s</span>, giving the
                        visitor time to raise the handset, then the default media begins. The wait resets on each hang, and applies once per pickup —
                        if a trigger video plays and ends mid-call the default media resumes straight away.
                      </>
                    ) : (
                      <>The default media starts the instant the start signal arrives. Set a delay if visitors miss the opening while lifting the handset — 2–3 seconds is typical.</>
                    )}
                    <span className="block mt-1">Trigger videos below are never delayed — only this default media waits.</span>
                    {readyDelay > 0 && !String((config.readyMediaUrl as string) || '').trim() && (
                      <span className="block mt-1 text-amber-600 font-medium">No default media selected above, so this delay has nothing to hold back.</span>
                    )}
                  </p>
                </div>
              </div>
            </>
          )}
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
                <MediaField
                  label="Video"
                  value={v.videoUrl || ''}
                  onChange={(url) => updateVideo(idx, 'videoUrl', url)}
                  items={videoContent}
                  placeholder="Select video..."
                  siteId={siteId}
                  appName={config._appName as string | undefined}
                  accept="video/*,.mov,.m4v,.webm,.mkv,.avi"
                />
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

        </div>
      </ConfigSection>

      {/* Idle Content */}
      <ConfigSection id="idle-content" title="Idle Content" accentColor="#0d9488"
        description="What shows on screen while no video is playing — a single image, a slideshow, a looping video, or a generated GIF">
        <IdleContentConfig
          config={config}
          onChange={onChange}
          siteId={siteId}
          images={images}
          videos={videoContent}
          triggerNote="A trigger stops the slideshow and plays its video; when it ends, the slideshow restarts from the first image."
        />
      </ConfigSection>

      {/* Idle Screen */}
      <ConfigSection id="idle" title="Idle Screen" accentColor="#0891b2"
        description="Fallback attract screen when no idle content is set">
        <IdleScreenToggle config={config} onChange={onChange} images={images} videos={videoContent} siteId={siteId} />
      </ConfigSection>

    </ConfigPageLayout>
  );
}
