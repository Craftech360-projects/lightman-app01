import {
  useConfigData, contentPicker, InputSourceConfig,
  ConfigSection, ConfigPageLayout, LABEL_CLS, INPUT_CLS,
  type ConfigPanelProps, type SectionDef,
} from './SharedConfigFields';
import { IdleContentConfig } from './IdleContentConfig';

const SECTIONS: SectionDef[] = [
  { id: 'input', title: 'Input Source', color: '#d97706' },
  { id: 'content', title: 'Photo Frame', color: '#c2185b' },
];

/**
 * CUSTOM 10 — Wipro Global Map.
 *
 * The map, callouts and copy are baked into the artwork and have nothing to
 * configure. What is configurable is the photo frame at the top of the portrait:
 * what shows there while idle, and the video a hardware trigger swaps in.
 */
export function Custom10GlobalMapConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { images, videos } = useConfigData(siteId);

  const set = (key: string, value: unknown) => onChange({ ...config, [key]: value });

  const inputSource = (config.inputSource as string) || 'com';

  const rawRepeatWindow = Number(config.repeatWindowMs);
  const repeatWindow = Number.isFinite(rawRepeatWindow) && rawRepeatWindow >= 0
    ? Math.min(rawRepeatWindow, 10000)
    : 400;

  return (
    <ConfigPageLayout sections={SECTIONS}>

      {/* Input Source */}
      <ConfigSection id="input" title="Input Source" accentColor="#d97706"
        description="How this app receives trigger signals — via COM (serial) or OSC (Open Sound Control)">
        <div className="space-y-4">
          <InputSourceConfig config={config} onChange={onChange} />

          {inputSource === 'com' && (
            <div>
              <label className={LABEL_CLS}>Trigger digit</label>
              <input
                type="text"
                value={(config.comSignal as string) || ''}
                onChange={(e) => set('comSignal', e.target.value.trim())}
                placeholder="Any digit 1–9"
                maxLength={1}
                className={`${INPUT_CLS} font-mono max-w-[220px]`}
              />
              <p className="mt-1.5 text-xs text-surface-400 leading-relaxed">
                Leave blank and any digit 1–9 from the controller triggers the video. Set it to pin
                the trigger to one button when several apps share a controller. Digit 0 is the
                released/idle state most controllers send and never triggers.
              </p>
            </div>
          )}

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
              title="How long a signal counts as one activation still being held instead of a new press"
            />
            <p className="mt-1.5 text-xs text-surface-400 leading-relaxed">
              A signal arriving again within{' '}
              <span className="font-medium text-surface-600">{repeatWindow}ms</span> is treated as
              one activation still being held, and is ignored. This matters here because a trigger
              received while the video is playing sends the frame back to idle — without the window,
              a single bouncing press would start the video and stop it again a few milliseconds later.
              <span className="block mt-1">
                Leave it at 400 for push buttons. Raise it if the hardware streams its value
                continuously while a visitor is present (a sensor or latching relay) and you see the
                video flicker on and off — 3000 is a safe value for those.
              </span>
            </p>
          </div>
        </div>
      </ConfigSection>

      {/* Photo Frame */}
      <ConfigSection id="content" title="Photo Frame" accentColor="#c2185b"
        description="The framed panel at the top of the portrait — what shows there while idle, and the video a trigger plays in it">
        <div className="space-y-4">
          {contentPicker('videoUrl', 'Trigger Video', videos, 'Select video...', config, onChange, siteId, 'video/*')}

          <p className="text-xs text-surface-500 bg-surface-50 border border-surface-100 rounded-lg px-3 py-2 leading-relaxed">
            The video plays inside the photo frame only — the map, headline and copy stay on screen,
            and visitors can still press and hold the map pins while it runs. It returns to the idle
            content when it ends, or when another trigger arrives.
          </p>

          <div className="pt-2 border-t border-surface-100">
            <IdleContentConfig
              config={config}
              onChange={onChange}
              siteId={siteId}
              images={images}
              videos={videos}
              triggerNote="Shown in the photo frame while nothing is playing. A trigger swaps it for the video above; the frame returns here afterwards. With nothing set, the map's own supplied photo is used."
            />
          </div>
        </div>
      </ConfigSection>

    </ConfigPageLayout>
  );
}
