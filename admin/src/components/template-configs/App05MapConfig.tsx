import { useFieldHelpers, useConfigData, contentPicker, type ConfigPanelProps } from './SharedConfigFields';

export function App05MapConfig({ config, onChange, siteId }: ConfigPanelProps) {
  const { numberField, note } = useFieldHelpers(config, onChange);
  const { images } = useConfigData(siteId);

  return (
    <div className="space-y-3">
      {contentPicker('mapImageUrl', 'Map Image', images, 'Select a map image...', config, onChange, siteId, 'image/*')}
      {numberField('inactivityTimeout', 'Inactivity Timeout (sec)', { min: 5, max: 120 })}
      {note('Configure sections, POIs, and You Are Here marker via Advanced Configuration JSON.')}
      {note('JSON fields: config.sections[], config.pois[], config.youAreHere, config.timeEstimates')}
    </div>
  );
}
