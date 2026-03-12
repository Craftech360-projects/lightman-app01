import { useFieldHelpers, useConfigData, contentPicker, ExhibitionPicker, type ConfigPanelProps } from './SharedConfigFields';

// ==========================================
// Proximity Trigger
// ==========================================

export function ProximityConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { textField, numberField } = useFieldHelpers(config, onChange);
  const { contentItems } = useConfigData(siteId);

  return (
    <div className="space-y-3">
      {textField('controllerId', 'Controller ID')}
      {numberField('activationDistance', 'Activation Distance (cm)')}
      {contentPicker('contentUrl', 'Content', contentItems, 'Select content...', config, onChange, siteId)}
    </div>
  );
}

// ==========================================
// Touch Scroll
// ==========================================

export function TouchScrollConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { checkboxField, numberField } = useFieldHelpers(config, onChange);
  const { contentItems } = useConfigData(siteId);

  return (
    <div className="space-y-3">
      {contentPicker('contentUrl', 'Content', contentItems, 'Select content...', config, onChange, siteId)}
      {checkboxField('autoScroll', 'Auto Scroll')}
      {!!config.autoScroll && numberField('autoScrollSpeed', 'Scroll Speed')}
    </div>
  );
}

// ==========================================
// Multi-Screen
// ==========================================

export function MultiScreenConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { numberField } = useFieldHelpers(config, onChange);
  const { exhibitions } = useConfigData(siteId);

  return (
    <div className="space-y-3">
      <ExhibitionPicker configKey="exhibitId" label="Exhibition" exhibitions={exhibitions} config={config} onChange={onChange} />
      <div className="grid grid-cols-2 gap-3 max-w-sm">
        {numberField('screenIndex', 'Screen Index')}
        {numberField('totalScreens', 'Total Screens')}
      </div>
    </div>
  );
}

// ==========================================
// Diagnostics
// ==========================================

export function DiagnosticsConfig() {
  return (
    <div className="space-y-3">
      <p className="text-xs text-surface-400 italic">Diagnostics mode — no additional config required.</p>
    </div>
  );
}
