import {
  useFieldHelpers, IdleScreenToggle, useConfigData,
  ConfigSection, ConfigPageLayout, type ConfigPanelProps, type SectionDef,
  LABEL_CLS, INPUT_CLS,
} from './SharedConfigFields';

const SECTIONS: SectionDef[] = [
  { id: 'settings', title: 'Settings', color: '#6366f1' },
  { id: 'idle', title: 'Idle Screen', color: '#0891b2' },
];

export function Custom01TimelineConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { set } = useFieldHelpers(config, onChange);
  const { images, videos } = useConfigData(siteId);

  return (
    <ConfigPageLayout sections={SECTIONS}>

      <ConfigSection id="settings" title="Settings" accentColor="#6366f1"
        description="Inactivity timeout before returning to idle state">
        <div className="space-y-4">
          <div>
            <label className={LABEL_CLS}>Inactivity Timeout (seconds)</label>
            <input
              type="number"
              min={5}
              max={300}
              className={INPUT_CLS}
              value={(config.inactivityTimeoutSec as number) ?? 15}
              onChange={(e) => set('inactivityTimeoutSec', Number(e.target.value))}
            />
          </div>
        </div>
      </ConfigSection>

      <ConfigSection id="idle" title="Idle Screen" accentColor="#0891b2"
        description="Fallback screen when idle state is not the built-in dandelion animation">
        <IdleScreenToggle config={config} onChange={onChange} images={images} videos={videos} siteId={siteId} />
      </ConfigSection>

    </ConfigPageLayout>
  );
}
