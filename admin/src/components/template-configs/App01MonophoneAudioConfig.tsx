import {
  useConfigData, contentPicker, MediaField, InputSourceConfig, SegmentedControl,
  LABEL_CLS, INPUT_CLS,
  ConfigSection, ConfigPageLayout, type ConfigPanelProps, type SectionDef,
} from './SharedConfigFields';

interface MonophoneAudioClip {
  id: string;
  signal: string;
  label?: string;
  audioUrl: string;
}

interface MonophoneAudioMaster {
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
  { id: 'audios', title: 'Audio & Signals', color: '#c2185b' },
];

function genId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `a-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function App01MonophoneAudioConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { contentItems } = useConfigData(siteId);
  const audioContent = contentItems.filter((c) => c.type === 'audio');
  const set = (key: string, value: unknown) => onChange({ ...config, [key]: value });

  const inputSource = (config.inputSource as string) || 'com';
  const audios: MonophoneAudioClip[] = Array.isArray(config.audios) ? (config.audios as MonophoneAudioClip[]) : [];

  const master: MonophoneAudioMaster = (config.masterTrigger as MonophoneAudioMaster) || {};
  const setMaster = (patch: Partial<MonophoneAudioMaster>) => set('masterTrigger', { ...master, ...patch });
  const masterSource = master.inputSource || inputSource;
  const masterNeedsOwnOsc = masterSource === 'osc' && inputSource !== 'osc';
  const mixedChannels = !!master.enabled && masterSource !== inputSource;

  const setAudios = (next: MonophoneAudioClip[]) => set('audios', next);

  const addAudio = () => {
    // Suggest the next sequential signal value
    const nextSignal = String(audios.length + 1);
    setAudios([...audios, { id: genId(), signal: nextSignal, label: '', audioUrl: '' }]);
  };

  const updateAudio = (index: number, field: keyof MonophoneAudioClip, value: string) => {
    setAudios(audios.map((a, i) => (i === index ? { ...a, [field]: value } : a)));
  };

  const removeAudio = (index: number) => {
    setAudios(audios.filter((_, i) => i !== index));
  };

  const moveAudio = (from: number, to: number) => {
    if (to < 0 || to >= audios.length) return;
    const next = [...audios];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    setAudios(next);
  };

  const signalHint = inputSource === 'com'
    ? 'Serial digit the controller sends (0–9)'
    : 'OSC value sent with the address (1, 2, 3…)';

  const zeroMapped = audios.some((a) => String(a.signal ?? '').trim() === '0');

  const volume = typeof config.volume === 'number' ? (config.volume as number) : 100;

  const rawRepeatWindow = Number(config.repeatWindowMs);
  const repeatWindow = Number.isFinite(rawRepeatWindow) && rawRepeatWindow >= 0 ? Math.min(rawRepeatWindow, 10000) : 400;

  const rawEarDelay = Number(config.defaultAudioDelaySec);
  const earDelay = Number.isFinite(rawEarDelay) && rawEarDelay > 0 ? Math.min(rawEarDelay, 30) : 0;

  return (
    <ConfigPageLayout sections={SECTIONS}>

      {/* Input Source */}
      <ConfigSection id="input" title="Input Source" accentColor="#d97706"
        description="How this app receives trigger signals — via COM (serial) or OSC (Open Sound Control)">
        <div className="space-y-3">
          <InputSourceConfig config={config} onChange={onChange} />
          <p className="text-xs text-surface-500 bg-surface-50 border border-surface-100 rounded-lg px-3 py-2 leading-relaxed">
            <span className="font-medium text-surface-600">Audio only — the screen stays black.</span> This app never draws
            anything; a trigger changes what is heard, not what is seen. There is no idle image and no idle screen to configure.
          </p>
          <p className="text-xs text-surface-500 bg-surface-50 border border-surface-100 rounded-lg px-3 py-2 leading-relaxed">
            {inputSource === 'osc'
              ? 'OSC mode: send to a single address (set above). The integer value selects the audio — value 1 plays the clip whose signal is "1", value 2 plays "2", and so on.'
              : 'COM mode: the controller sends a digit (0–9) over serial; that digit selects the matching audio clip.'}
          </p>
          <p className="text-xs text-surface-500 bg-surface-50 border border-surface-100 rounded-lg px-3 py-2 leading-relaxed">
            {zeroMapped
              ? 'Signal 0 is mapped to a clip below, so it plays instead of stopping. Use the Hang signal to return to silence.'
              : 'Signal 0 stops the current clip and returns to silence — sensors and relays send 0 on release. Map a clip to signal 0 below if you need it to play something instead.'}
            <span className="block mt-1">
              Sending a signal again replays its clip from the beginning, even while that clip is still playing — see the
              repeat window below.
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
              being held, and is ignored. After that gap it counts as a new press and restarts the clip from the
              beginning — including the clip already playing.
              <span className="block mt-1">
                Leave it at 400 for push buttons. Raise it if the hardware streams its value continuously while a
                visitor is present (a sensor or latching relay) and you hear the clip restarting over and over — 3000
                is a safe value for those.
              </span>
            </p>
          </div>

          <div>
            <label className={LABEL_CLS}>Volume ({volume}%)</label>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={volume}
              onChange={(e) => set('volume', Number(e.target.value))}
              className="w-full max-w-[320px] accent-primary-600"
            />
          </div>
        </div>
      </ConfigSection>

      {/* Start / Hang Control */}
      <ConfigSection id="master" title="Start / Hang Control" accentColor="#7c3aed"
        description="Optional master gate — a start (pickup) signal arms the app and begins the default audio, a hang signal cuts it.">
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
                    title="Signal value that arms the app and lets audio play"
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
                    title="Signal value that stops the current clip and disarms the app"
                  />
                </div>
              </div>
              <p className="text-xs text-surface-500 bg-surface-50 border border-surface-100 rounded-lg px-3 py-2 leading-relaxed">
                When gated, audio stays off until the <span className="font-mono">Start</span> signal arrives. The{' '}
                <span className="font-mono">Hang</span> signal immediately cuts the playing clip, returns to silence, and
                ignores triggers until the next start.
                {mixedChannels ? (
                  <span className="block mt-1">
                    Start/Hang use <span className="font-mono uppercase">{masterSource}</span> while audio uses{' '}
                    <span className="font-mono uppercase">{inputSource}</span> — they&apos;re routed by channel, so the start/hang values can overlap with clip signals.
                  </span>
                ) : (
                  <span className="block mt-1">Same channel as audio — use values that aren&apos;t assigned to any clip below.</span>
                )}
                {!String(master.startSignal || '').trim() && (
                  <span className="block mt-1 text-amber-600 font-medium">Set a start signal — until then gating stays off and clips play normally.</span>
                )}
              </p>

              <div className="pt-2 border-t border-surface-100">
                {contentPicker('defaultAudioUrl', 'Default audio after start', audioContent, 'Select the audio played until a trigger...', config, onChange, siteId, 'audio/*')}
                <p className="mt-1.5 text-xs text-surface-400 leading-relaxed">
                  Loops from the moment the start signal arrives (restarting on each start) until a trigger interrupts it. If left empty, the line stays silent until a trigger.
                  {audios.length === 0 && (
                    <span className="block mt-1 text-surface-500">No trigger clips added below — the app runs in <span className="font-medium">pick &amp; hang</span> mode: start loops this audio, hang returns to silence.</span>
                  )}
                </p>

                <div className="mt-3">
                  <label className={LABEL_CLS}>Handset-to-ear delay (seconds)</label>
                  <input
                    type="number"
                    value={config.defaultAudioDelaySec === undefined || config.defaultAudioDelaySec === null ? '' : (config.defaultAudioDelaySec as number)}
                    onChange={(e) => set('defaultAudioDelaySec', e.target.value === '' ? undefined : Number(e.target.value))}
                    placeholder="0"
                    min={0}
                    max={30}
                    step={0.5}
                    className={`${INPUT_CLS} max-w-[220px]`}
                    title="Seconds to wait after the start signal before the default audio begins"
                  />
                  <p className="mt-1.5 text-xs text-surface-400 leading-relaxed">
                    {earDelay > 0 ? (
                      <>
                        After a start signal the line stays silent for <span className="font-medium text-surface-600">{earDelay}s</span>, giving the
                        visitor time to raise the handset, then the default audio begins. The wait resets on each hang, and applies once per pickup —
                        if a clip plays and ends mid-call the default resumes straight away.
                      </>
                    ) : (
                      <>The default audio starts the instant the start signal arrives. Set a delay if visitors miss the opening words while lifting the handset — 2–3 seconds is typical.</>
                    )}
                    <span className="block mt-1">Trigger clips below are never delayed — only this default audio waits.</span>
                    {earDelay > 0 && !String((config.defaultAudioUrl as string) || '').trim() && (
                      <span className="block mt-1 text-amber-600 font-medium">No default audio selected above, so this delay has nothing to hold back.</span>
                    )}
                  </p>
                </div>
              </div>
            </>
          )}
        </div>
      </ConfigSection>

      {/* Audio & Signals */}
      <ConfigSection id="audios" title="Audio & Signals" accentColor="#c2185b"
        description="Map each signal to an audio clip. A new signal interrupts the current clip and switches immediately.">
        <div className="space-y-3">
          {audioContent.length === 0 && (
            <p className="text-xs text-amber-600 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2 leading-relaxed">
              No audio in this site&apos;s content library yet. Add a clip below and use its <span className="font-medium">Upload</span> button, or add mp3, wav, m4a, aac and ogg files under Content — only audio can be selected here.
            </p>
          )}

          {audios.length === 0 && (
            <div className="px-4 py-8 text-center text-sm text-surface-400 border border-dashed border-surface-200 rounded-xl">
              No audio yet. Click &quot;Add Audio&quot; to map your first signal.
            </div>
          )}

          {audios.map((a, idx) => (
            <div key={a.id || idx} className="flex items-start gap-3 p-3 rounded-xl border border-surface-200 bg-surface-50/60">
              <div className="flex flex-col gap-1 pt-1 shrink-0">
                <button type="button" onClick={() => moveAudio(idx, idx - 1)} disabled={idx === 0}
                  className="text-surface-400 hover:text-surface-600 disabled:opacity-30 text-xs leading-none" title="Move up">▲</button>
                <span className="text-xs text-surface-400 text-center">{idx + 1}</span>
                <button type="button" onClick={() => moveAudio(idx, idx + 1)} disabled={idx === audios.length - 1}
                  className="text-surface-400 hover:text-surface-600 disabled:opacity-30 text-xs leading-none" title="Move down">▼</button>
              </div>

              <div className="flex-1 min-w-0 space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className={LABEL_CLS}>Signal</label>
                    <input
                      type="text"
                      value={a.signal}
                      onChange={(e) => updateAudio(idx, 'signal', e.target.value)}
                      placeholder="e.g. 1"
                      className={`${INPUT_CLS} font-mono`}
                      title={signalHint}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className={LABEL_CLS}>Label (optional)</label>
                    <input
                      type="text"
                      value={a.label || ''}
                      onChange={(e) => updateAudio(idx, 'label', e.target.value)}
                      placeholder="Description"
                      className={INPUT_CLS}
                    />
                  </div>
                </div>
                <MediaField
                  label="Audio"
                  value={a.audioUrl || ''}
                  onChange={(url) => updateAudio(idx, 'audioUrl', url)}
                  items={audioContent}
                  placeholder="Select audio..."
                  siteId={siteId}
                  appName={config._appName as string | undefined}
                  accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg"
                />
              </div>

              <button type="button" onClick={() => removeAudio(idx)}
                className="p-1.5 mt-1 text-surface-400 hover:text-red-500 transition-colors shrink-0" title="Remove audio">
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12" /></svg>
              </button>
            </div>
          ))}

          <button type="button" onClick={addAudio}
            className="h-9 px-4 rounded-xl border border-surface-300 text-sm font-medium text-surface-600 hover:bg-surface-50 inline-flex items-center gap-1.5">
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 5v14M5 12h14" /></svg>
            Add Audio
          </button>

          {audios.length > 0 && (
            <p className="text-sm text-surface-400">{audios.length} clip{audios.length === 1 ? '' : 's'} — {signalHint.toLowerCase()}</p>
          )}
        </div>
      </ConfigSection>

    </ConfigPageLayout>
  );
}
