import { useFieldHelpers, useConfigData, contentPicker, IdleScreenToggle, type ConfigPanelProps, INPUT_CLS } from './SharedConfigFields';

export function App05MapConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { numberField, textField, checkboxField, note } = useFieldHelpers(config, onChange);
  const { images, videos } = useConfigData(siteId);
  const set = (key: string, value: unknown) => onChange({ ...config, [key]: value });

  return (
    <div className="space-y-6">
      {/* ── Section: Map Content ── */}
      <div className="rounded-xl border border-surface-200 bg-surface-50/30 p-5">
        <h3 className="text-base font-bold text-surface-700 mb-4">Map Content</h3>
        <div className="space-y-4">
          {contentPicker('mapImageUrl', 'Map Image', images, 'Select a map image...', config, onChange, siteId, 'image/*')}
        </div>
      </div>

      {/* ── Section: You Are Here Marker ── */}
      <div className="rounded-xl border border-surface-200 bg-surface-50/30 p-5">
        <h3 className="text-base font-bold text-surface-700 mb-4">You Are Here Marker</h3>
        <div className="space-y-4">
          {checkboxField('showYouAreHere', 'Show "You Are Here" marker')}
          {!!(config.showYouAreHere) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {textField('youAreHereLabel', 'Marker Label', { placeholder: 'You Are Here' })}
              {numberField('youAreHereX', 'X Position (%)', { min: 0, max: 100 })}
              {numberField('youAreHereY', 'Y Position (%)', { min: 0, max: 100 })}
            </div>
          )}
        </div>
      </div>

      {/* ── Section: Navigation Sections ── */}
      <div className="rounded-xl border border-surface-200 bg-surface-50/30 p-5">
        <h3 className="text-base font-bold text-surface-700 mb-4">
          Navigation Sections <span className="font-normal text-surface-400">(clickable section buttons)</span>
        </h3>
        <div className="space-y-4">
          <SectionEditor
            sections={(config.sections as SectionEntry[]) || []}
            onChange={(sections) => set('sections', sections)}
          />
          {note('Sections create navigation buttons. Each section highlights its area on the map and shows its POIs.')}
        </div>
      </div>

      {/* ── Section: Settings ── */}
      <div className="rounded-xl border border-surface-200 bg-surface-50/30 p-5">
        <h3 className="text-base font-bold text-surface-700 mb-4">Settings</h3>
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {numberField('inactivityTimeout', 'Inactivity Timeout (sec)', { min: 5, max: 120 })}
          </div>
          {checkboxField('showTimeEstimates', 'Show time estimates per section')}
          {checkboxField('showAnimatedPathways', 'Show animated pathways to POIs')}
          {note('For detailed POI popup content and hotspot coordinates, use the Advanced Configuration JSON editor.')}
          {note('JSON fields: config.hotspots[], config.youAreHere, config.timeEstimates')}
        </div>
      </div>

      {/* ── Section: Idle Screen ── */}
      <div className="rounded-xl border border-surface-200 bg-surface-50/30 p-5">
        <h3 className="text-base font-bold text-surface-700 mb-4">Idle Screen</h3>
        <IdleScreenToggle config={config} onChange={onChange} images={images} videos={videos} siteId={siteId} />
      </div>
    </div>
  );
}

// ---- Section Editor ----
interface SectionEntry {
  id: string;
  label: string;
  color: string;
  timeEstimate: string;
}

function SectionEditor({ sections, onChange }: { sections: SectionEntry[]; onChange: (s: SectionEntry[]) => void }) {
  const addSection = () => {
    const id = 'section-' + Date.now();
    onChange([...sections, { id, label: '', color: '#3b82f6', timeEstimate: '' }]);
  };
  const removeSection = (index: number) => {
    onChange(sections.filter((_, i) => i !== index));
  };
  const updateSection = (index: number, field: keyof SectionEntry, value: string) => {
    onChange(sections.map((s, i) => i === index ? { ...s, [field]: value } : s));
  };

  return (
    <div className="space-y-2 max-w-lg">
      {sections.map((section, index) => (
        <div key={section.id} className="border border-surface-200 rounded-md p-3 bg-surface-50 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-surface-500">Section {index + 1}</span>
            <button type="button" onClick={() => removeSection(index)} className="p-1 text-surface-400 hover:text-red-500 transition-colors text-sm">✕</button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label className="block text-sm text-surface-400 mb-0.5">Label</label>
              <input type="text" value={section.label} onChange={(e) => updateSection(index, 'label', e.target.value)} placeholder="e.g. Origin" className={`${INPUT_CLS} !h-7 text-xs`} />
            </div>
            <div>
              <label className="block text-sm text-surface-400 mb-0.5">Color</label>
              <input type="color" value={section.color} onChange={(e) => updateSection(index, 'color', e.target.value)} className="h-7 w-full rounded border border-surface-300 cursor-pointer p-0.5" />
            </div>
          </div>
          <div>
            <label className="block text-sm text-surface-400 mb-0.5">Time Estimate</label>
            <input type="text" value={section.timeEstimate} onChange={(e) => updateSection(index, 'timeEstimate', e.target.value)} placeholder="e.g. 15 min" className={`${INPUT_CLS} !h-7 text-xs`} />
          </div>
        </div>
      ))}
      <button type="button" onClick={addSection} className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-primary-600 hover:text-primary-700 border border-dashed border-primary-300 rounded-lg hover:border-primary-400 transition-colors w-full justify-center">
        + Add Section
      </button>
    </div>
  );
}
