import {
  useFieldHelpers, IdleScreenToggle, useConfigData,
  ConfigSection, ConfigPageLayout, type ConfigPanelProps, type SectionDef,
  LABEL_CLS, INPUT_CLS,
} from './SharedConfigFields';

const SECTIONS: SectionDef[] = [
  { id: 'settings', title: 'Settings', color: '#059669' },
  { id: 'idle', title: 'Idle Screen', color: '#0891b2' },
];

export function Custom08MuseumKioskConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { set } = useFieldHelpers(config, onChange);
  const { images, videos } = useConfigData(siteId);

  return (
    <ConfigPageLayout sections={SECTIONS}>

      <ConfigSection id="settings" title="Settings" accentColor="#059669"
        description="Idle timeout before returning to screensaver">
        <div className="space-y-4">
          <div>
            <label className={LABEL_CLS}>Idle Timeout (milliseconds)</label>
            <input
              type="number"
              min={5000}
              max={600000}
              step={1000}
              className={INPUT_CLS}
              value={(config.idleTimeoutMs as number) ?? 60000}
              onChange={(e) => set('idleTimeoutMs', Number(e.target.value))}
            />
          </div>
        </div>
      </ConfigSection>

      <ConfigSection id="idle" title="Idle Screen" accentColor="#0891b2"
        description="Fallback idle screen (overrides built-in screensaver)">
        <IdleScreenToggle config={config} onChange={onChange} images={images} videos={videos} siteId={siteId} />
      </ConfigSection>

    </ConfigPageLayout>
  );
}
