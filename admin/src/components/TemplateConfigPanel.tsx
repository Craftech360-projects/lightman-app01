import { CONFIG_PANELS } from './template-configs';
import { ORIENTATION_OPTIONS, LABEL_CLS, INPUT_CLS } from './template-configs/SharedConfigFields';

interface TemplateConfigPanelProps {
  template: string;
  config: Record<string, unknown>;
  onChange: (config: Record<string, unknown>) => void;
  siteId: string;
}

export function TemplateConfigPanel({ template, config, onChange, siteId }: TemplateConfigPanelProps) {
  const Panel = CONFIG_PANELS[template];
  if (!Panel) return null;

  return (
    <div className="space-y-6">
      <Panel config={config} onChange={onChange} siteId={siteId} />

      {/* Global display settings */}
      <div className="bg-white rounded-2xl border border-surface-200 p-6" style={{ borderLeft: '3px solid #64748b' }}>
        <h3 className="text-sm font-bold text-surface-900 mb-4">Screen Settings</h3>
        <div className="max-w-[220px]">
          <label className={LABEL_CLS}>Orientation</label>
          <select
            value={(config.orientation as string) || 'landscape'}
            onChange={(e) => onChange({ ...config, orientation: e.target.value })}
            className={INPUT_CLS}
          >
            {ORIENTATION_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>
      </div>
    </div>
  );
}
