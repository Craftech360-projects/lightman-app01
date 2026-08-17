import {
  useConfigData, contentPicker, IdleScreenToggle, InputSourceConfig,
  ConfigSection, ConfigPageLayout, type ConfigPanelProps, type SectionDef,
} from './SharedConfigFields';
import { IdleContentConfig } from './IdleContentConfig';

const SECTIONS: SectionDef[] = [
  { id: 'input', title: 'Input Source', color: '#d97706' },
  { id: 'content', title: 'Content', color: '#c2185b' },
  { id: 'idle', title: 'Idle Screen', color: '#0891b2' },
];

export function Custom07OscConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { images, videos } = useConfigData(siteId);

  return (
    <ConfigPageLayout sections={SECTIONS}>

      {/* Input Source */}
      <ConfigSection id="input" title="Input Source" accentColor="#d97706"
        description="Choose how this app receives trigger signals — via COM (serial) or OSC (Open Sound Control)">
        <InputSourceConfig config={config} onChange={onChange} />
      </ConfigSection>

      {/* Content */}
      <ConfigSection id="content" title="Content" accentColor="#c2185b"
        description="Video to play on trigger, and what shows while idle">
        <div className="space-y-4">
          {contentPicker('videoUrl', 'Trigger Video', videos, 'Select video...', config, onChange, siteId, 'video/*')}

          <div className="pt-2 border-t border-surface-100">
            <IdleContentConfig
              config={config}
              onChange={onChange}
              siteId={siteId}
              images={images}
              videos={videos}
            />
          </div>
        </div>
      </ConfigSection>

      {/* Idle Screen */}
      <ConfigSection id="idle" title="Idle Screen" accentColor="#0891b2"
        description="Fallback attract screen when no idle image or slideshow is set">
        <IdleScreenToggle config={config} onChange={onChange} images={images} videos={videos} siteId={siteId} />
      </ConfigSection>

    </ConfigPageLayout>
  );
}
